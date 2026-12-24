/**
 * The run of one or more PDFs. It lives outside the page's components, so it goes on while the
 * visitor looks at another page of the site.
 *
 * The rule: a problem with one file is only that file's problem. Problems that every file would
 * have (no connection, a limit, a wrong key) hold or stop the queue instead of failing each file.
 */
import { assignMarkdownNames } from '@/lib/files'
import { MARKER_CONFIG } from '@/lib/marker/config'
import type { MarkerOptions } from '@/lib/marker/types'
import { isOffline, untilOnline } from './connection'
import { convertFile, type ConversionSource } from './convertFile'
import { ConversionError, errorMessage } from './errors'
import { createPool } from './pool'
import { createRunStorage, type RunStorage } from './savedRun'
import { sleep } from './sleep'
import type { ConversionService, ConvertedPdf } from './types'

export type FileStatus = 'queued' | 'uploading' | 'converting' | 'done' | 'failed' | 'cancelled'

export interface RunFile {
  id: string
  name: string
  /** Name of the result, unique in the run */
  outputName: string
  size: number
  status: FileStatus
  /** Why it failed */
  error?: string
  /** What is not perfect about a finished file */
  warning?: string
  /** Whether the visitor can try this file again */
  canRetry: boolean
  imageCount: number
  /** The visitor has saved the result */
  downloaded: boolean
  startedAt?: number
  endedAt?: number
}

export interface RunState {
  phase: 'idle' | 'running' | 'cancelling' | 'finished'
  files: RunFile[]
  /** The queue waits, and goes on by itself */
  pause: { reason: 'offline' | 'rate-limit'; until?: number; /** It takes seconds, not up to an hour */ short?: boolean } | null
  /** About the whole run */
  notice?: string
  folderName: string | null
  /** Brought back after a reload */
  restored: boolean
}

export interface RunRequest {
  service: ConversionService
  options: MarkerOptions
}

export interface FileResult extends ConvertedPdf {
  name: string
}

/** What the page shouldn't see about a file */
interface Item {
  /** Missing after a reload */
  file?: File
  /** A submitted job whose result we don't have yet */
  jobUrl?: string
  /** How to convert it. Missing after a reload when the key is gone. */
  request?: RunRequest
  mode: 'free' | 'paid'
  options: MarkerOptions
  /** Times it was accepted and then failed, in this run */
  jobFailures?: number
  /** Times it had to wait for a limit, in this run */
  limitWaits?: number
}

type Log = (type: 'info' | 'success' | 'error', message: string, data?: Record<string, unknown>) => void

/** Extra tries for a job that was accepted and then failed: each one is a full conversion */
const MAX_JOB_RETRIES = 1
/** A file that can't be sent for this long, while the browser says it is online, has failed */
const CONNECTION_GIVE_UP_MS = 3 * 60_000
const CONNECTION_GIVE_UP_TRIES = 6
const CONNECTION_RETRY_MAX_MS = 30_000
/** A finished download is assumed to have worked after this long */
const DOWNLOAD_SETTLED_MS = 10 * 60_000
/** The hourly limit can also end this soon, but then the text about a short wait is right too */
const SHORT_WAIT_MS = 60_000
/** So a limit that never ends can't keep a file waiting forever */
const MAX_LIMIT_WAITS = 60

/** More does not fit on the picture of a page */
const EXCERPT_LENGTH = 700

const IDLE: RunState = { phase: 'idle', files: [], pause: null, folderName: null, restored: false }

const isUnfinished = ({ status }: RunFile) => status === 'queued' || status === 'uploading' || status === 'converting'

export function createConversionRun(storage: RunStorage = createRunStorage()) {
  let state = IDLE
  let runId = ''
  let items = new Map<string, Item>()
  let results = new Map<string, ConvertedPdf>()
  let controller = new AbortController()
  let pool: ReturnType<typeof createPool> | undefined
  /** False once saving has failed: then the results exist only in this page */
  let isSaved = true
  let log: Log = () => {}
  const listeners = new Set<() => void>()

  function setState(change: Partial<RunState>) {
    state = { ...state, ...change }
    listeners.forEach(listener => listener())
  }

  const fileOf = (id: string) => state.files.find(file => file.id === id)

  function update(ids: string[], change: Partial<RunFile>) {
    setState({ files: state.files.map(file => (ids.includes(file.id) ? { ...file, ...change } : file)) })
    save()
  }

  function save() {
    if (!runId || state.files.length === 0) return
    const id = runId
    const files = state.files.flatMap(file => {
      const item = items.get(file.id)
      return item ? [{ ...file, jobUrl: item.jobUrl, mode: item.mode, options: item.options }] : []
    })
    void storage.saveRun({ id, savedAt: Date.now(), folderName: state.folderName, files }).then(ok => {
      if (id === runId && !ok) isSaved = false
    })
  }

  function fail(id: string, error: ConversionError) {
    log('error', `Conversion failed: ${error.message}`, { filename: fileOf(id)?.name })
    const item = items.get(id)
    // Nothing may be left that notices the connection. Others may get through anyway: a proxy can
    // block only large uploads, for example.
    if (state.pause?.reason === 'offline') {
      setState({ pause: null })
      pool?.pause(0)
    }
    update([id], {
      status: 'failed',
      error: error.visitorMessage,
      canRetry: !error.details.badFile && !!(item?.file || item?.jobUrl),
      endedAt: Date.now(),
    })
  }

  /** Convert one file, however many attempts that takes */
  async function convert(
    id: string,
    queue: ReturnType<typeof createPool>,
    signal: AbortSignal
  ): Promise<void> {
    const item = items.get(id)
    if (!item?.request) return
    const { service, options } = item.request
    let submitFailures = 0
    let connectionFailures = 0
    let connectionLostAt = 0

    const onConnection = (connected: boolean) => {
      if (connected && state.pause?.reason === 'offline') {
        setState({ pause: null })
        queue.pause(0)
      } else if (!connected && !signal.aborted && state.pause?.reason !== 'rate-limit') {
        setState({ pause: { reason: 'offline' } })
        // Look again after a while, in case no other file is left to notice that it is back
        queue.pause(isOffline() ? Infinity : Date.now() + CONNECTION_RETRY_MAX_MS)
      }
    }

    update([id], {
      status: item.jobUrl ? 'converting' : 'uploading',
      error: undefined,
      startedAt: fileOf(id)?.startedAt ?? Date.now(),
      endedAt: undefined,
    })

    while (true) {
      let accepted = false
      try {
        const source: ConversionSource | null = item.jobUrl
          ? { jobUrl: item.jobUrl }
          : item.file ? { file: item.file } : null
        if (!source) throw new ConversionError('This file is no longer available. Add it again.', { badFile: true })

        const result = await convertFile(source, service, options, {
          signal,
          onConnection,
          onAccepted: jobUrl => {
            accepted = true
            connectionFailures = 0
            item.jobUrl = jobUrl
            if (fileOf(id)?.status !== 'converting') update([id], { status: 'converting' })
          },
        })
        results.set(id, result)
        const wasSaved = await storage.saveResult(runId, id, result)
        // Cleared in the meantime
        if (!items.has(id)) return
        // Only now: until the result is saved, a reload needs the job
        item.jobUrl = undefined
        if (!wasSaved) isSaved = false
        log('success', 'File converted', { filename: fileOf(id)?.name })
        update([id], {
          status: 'done',
          warning: result.warning,
          imageCount: Object.keys(result.images).length,
          canRetry: false,
          endedAt: Date.now(),
        })
        return
      } catch (thrown) {
        if (!items.has(id)) return
        const error = thrown instanceof ConversionError ? thrown : new ConversionError(errorMessage(thrown))
        const { jobKept, stopsRun, retryAfterMs, network } = error.details
        if (!jobKept) item.jobUrl = undefined

        if (signal.aborted) {
          return update([id], { status: 'cancelled', canRetry: !!item.file, endedAt: Date.now() })
        }

        if (stopsRun) {
          const rest = queue.drain()
          fail(id, error)
          update(rest, { status: 'failed', error: `Not started: ${error.visitorMessage}`, canRetry: true })
          return setState({ notice: error.visitorMessage })
        }

        if (retryAfterMs && (item.limitWaits ?? 0) < MAX_LIMIT_WAITS) {
          item.limitWaits = (item.limitWaits ?? 0) + 1
          const until = Math.max(Date.now() + retryAfterMs, state.pause?.until ?? 0)
          log('info', `Waiting for a limit: ${error.message}`, { seconds: Math.round(retryAfterMs / 1000) })
          queue.putBack(id)
          update([id], { status: 'queued', startedAt: undefined })
          setState({ pause: { reason: 'rate-limit', until, short: until - Date.now() <= SHORT_WAIT_MS } })
          return queue.pause(until)
        }

        if (network && !accepted) {
          if (connectionFailures++ === 0) connectionLostAt = Date.now()
          onConnection(false)
          if (isOffline()) {
            await untilOnline(signal)
            connectionFailures = 0
            continue
          }
          if (connectionFailures < CONNECTION_GIVE_UP_TRIES || Date.now() - connectionLostAt < CONNECTION_GIVE_UP_MS) {
            await sleep(Math.min(1000 * 2 ** (connectionFailures - 1), CONNECTION_RETRY_MAX_MS), signal)
            continue
          }
          return fail(id, error)
        }

        const failures = accepted ? (item.jobFailures = (item.jobFailures ?? 0) + 1) : ++submitFailures
        if (!error.retryable || failures > (accepted ? MAX_JOB_RETRIES : service.batch.maxRetries)) {
          return fail(id, error)
        }
        // The PDF is gone after a reload, so there is nothing to send again
        if (!item.file) return fail(id, error)
        update([id], { status: 'uploading' })
        const { RETRY_DELAY_BASE_MS, RETRY_DELAY_MAX_MS } = MARKER_CONFIG.BATCH
        await sleep(Math.min(RETRY_DELAY_BASE_MS * 2 ** (failures - 1), RETRY_DELAY_MAX_MS), signal)
      }
    }
  }

  /** Put files in the queue, and start one if there is none */
  function enqueue(ids: string[], request: RunRequest) {
    for (const id of ids) {
      const item = items.get(id)!
      // A job can only be found again at the service that has it
      if (item.mode !== request.service.mode) item.jobUrl = undefined
      item.request = request
      item.mode = request.service.mode
      item.options = request.options
      item.jobFailures = 0
      item.limitWaits = 0
    }
    if (!pool) {
      controller = new AbortController()
      const { signal } = controller
      const queue = createPool(
        request.service.batch,
        id => {
          // A rate-limit pause is over once a file gets its turn
          if (state.pause?.reason === 'rate-limit' && Date.now() >= (state.pause.until ?? 0)) setState({ pause: null })
          return convert(id, queue, signal).catch(error => {
            // Can't happen, but a bug in one file must not stop the others
            console.error('Unexpected conversion error:', error)
            if (items.has(id)) fail(id, new ConversionError(errorMessage(error)))
          })
        },
        () => {
          if (pool !== queue) return
          pool = undefined
          // Results that exist only in this page still need the warning
          if (isSaved) window.removeEventListener('beforeunload', warnBeforeUnload)
          window.removeEventListener('pagehide', onPageHide)
          setState({ phase: 'finished', pause: null })
          log('info', 'Run finished', {
            done: state.files.filter(f => f.status === 'done').length,
            failed: state.files.filter(f => f.status === 'failed').length,
            cancelled: state.files.filter(f => f.status === 'cancelled').length,
          })
        }
      )
      pool = queue
      window.addEventListener('beforeunload', warnBeforeUnload)
      window.addEventListener('pagehide', onPageHide)
    }
    setState({ phase: 'running', notice: undefined })
    update(ids, { status: 'queued', error: undefined, startedAt: undefined, endedAt: undefined })
    pool.add(ids)
  }

  /** Put new files at the end of the list and in the queue */
  function addFiles(files: File[], folderName: string | null, request: RunRequest) {
    const names = assignMarkdownNames(files, new Map(state.files.map(file => [new File([], file.name), file.outputName])))
    const added = files.map((file): RunFile => {
      const id = newId()
      items.set(id, { file, mode: request.service.mode, options: request.options })
      return {
        id,
        name: file.name,
        outputName: names.get(file)!,
        size: file.size,
        status: 'queued',
        canRetry: true,
        imageCount: 0,
        downloaded: false,
      }
    })
    setState({ files: [...state.files, ...added], folderName })
    enqueue(added.map(file => file.id), request)
  }

  /** Only ask when leaving loses something: PDFs that are not sent yet, or results that are not saved */
  function warnBeforeUnload(event: BeforeUnloadEvent) {
    const losesFiles = pool && state.files.some(({ status }) => status === 'queued' || status === 'uploading')
    const losesResults = !isSaved && (pool || state.files.some(file => file.status === 'done' && !file.downloaded))
    if (!losesFiles && !losesResults) return
    event.preventDefault()
    event.returnValue = '' // Chrome requires this
  }

  /** Jobs go on when the page closes, because the next visit can pick up their results */
  function onPageHide(event: PageTransitionEvent) {
    if (!isSaved && !event.persisted) controller.abort()
  }

  function clear() {
    controller.abort()
    pool?.drain()
    pool = undefined
    window.removeEventListener('beforeunload', warnBeforeUnload)
    window.removeEventListener('pagehide', onPageHide)
    if (runId) void storage.remove(runId)
    runId = ''
    items = new Map()
    results = new Map()
    isSaved = true
    setState({ ...IDLE, notice: undefined })
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    getState: () => state,
    setLog(next: Log) {
      log = next
    },

    /**
     * Convert files. During a run they join it. Otherwise a new run starts, and only finished
     * files that were not downloaded yet stay in the list.
     */
    start(files: File[], folderName: string | null, request: RunRequest) {
      if (state.phase === 'cancelling' || files.length === 0) return
      if (pool) return addFiles(files, null, request)
      const kept = state.files.filter(file => file.status === 'done' && !file.downloaded)
      const keptItems = kept.map(file => [file.id, items.get(file.id)!] as const)
      const keptResults = kept.map(file => [file.id, results.get(file.id)!] as const)
      clear()

      runId = newId()
      items = new Map(keptItems)
      results = new Map(keptResults)
      for (const [id, result] of keptResults) {
        void storage.saveResult(runId, id, result).then(ok => { if (!ok) isSaved = false })
      }
      setState({ files: kept })
      addFiles(files, kept.length > 0 ? null : folderName, request)
    },

    /** Try files again: the given ones, or all that failed or were cancelled */
    retry(ids: string[] | undefined, request: RunRequest) {
      if (state.phase === 'cancelling') return
      const again = state.files
        .filter(file => file.canRetry && (file.status === 'failed' || file.status === 'cancelled'))
        .map(file => file.id)
        .filter(id => !ids || ids.includes(id))
      // Without the PDF there is only the job, and only the service that has it can find it
      const isElsewhere = (id: string) => !items.get(id)?.file && items.get(id)?.mode !== request.service.mode
      const elsewhere = again.filter(isElsewhere)
      if (elsewhere.length > 0) {
        const other = request.service.mode === 'free' ? 'paid' : 'free'
        update(elsewhere, { error: `Switch to ${other} mode and retry to get the result.` })
      }
      const here = again.filter(id => !isElsewhere(id))
      if (here.length > 0) enqueue(here, request)
    },

    /** Stop. Finished files stay. */
    cancel() {
      if (!pool) return
      const queue = pool
      setState({ phase: 'cancelling', pause: null })
      const rest = queue.drain()
      controller.abort()
      // Jobs from an earlier visit that were still waiting for their turn
      for (const id of rest) {
        const item = items.get(id)
        if (!item?.jobUrl) continue
        item.request?.service.resume(item.jobUrl).cancel?.().catch(() => {})
        item.jobUrl = undefined
      }
      const endedAt = Date.now()
      setState({
        files: state.files.map(file => rest.includes(file.id)
          ? { ...file, status: 'cancelled', canRetry: !!items.get(file.id)?.file, endedAt }
          : file),
      })
      save()
      // While everything waited (for a limit, for example), no file is left to end the run
      queue.settle()
    },

    clear,

    /** The results of the given files, or of every finished one */
    getResults(ids?: string[]): FileResult[] {
      return state.files.flatMap(file => {
        const result = results.get(file.id)
        return file.status === 'done' && result && (!ids || ids.includes(file.id))
          ? [{ ...result, name: file.outputName }]
          : []
      })
    },

    /** For the picture of a file. Missing after a reload. */
    getSource(id: string): File | undefined {
      return items.get(id)?.file
    },

    /** The start of a result, for its picture */
    getExcerpt(id: string): string | undefined {
      return results.get(id)?.markdown.slice(0, EXCERPT_LENGTH)
    },

    markDownloaded(ids: string[]) {
      update(ids, { downloaded: true })
    },

    /**
     * Bring back the run of a page that was reloaded or closed.
     * @param requestFor - How to reach a service, or null if that is not possible (no key)
     */
    async restore(requestFor: (mode: 'free' | 'paid', options: MarkerOptions) => RunRequest | null) {
      if (state.phase !== 'idle') return
      const saved = await storage.takeLatest()
      if (!saved) return
      const { run } = saved
      // Nothing left that the visitor could still want
      const isDone = run.files.every(file => file.status === 'done' ? file.downloaded : !file.jobUrl && !isUnfinished(file))
      const isSettled = isDone && Date.now() - run.savedAt > DOWNLOAD_SETTLED_MS
      if (isSettled || state.phase !== 'idle') {
        if (isSettled) await storage.remove(run.id)
        return
      }

      runId = run.id
      results = saved.results
      items = new Map(run.files.map(({ id, jobUrl, mode, options }) => [id, { jobUrl, mode, options }]))
      const running = run.files.filter(file => isUnfinished(file) && file.jobUrl)
      setState({
        phase: 'finished',
        restored: true,
        folderName: run.folderName,
        files: run.files.map(({ jobUrl, mode: _mode, options: _options, ...file }): RunFile => {
          if (file.status === 'done') {
            return results.has(file.id)
              ? file
              : { ...file, status: 'failed', error: 'The result was lost. Add this file again.', canRetry: false }
          }
          if (isUnfinished(file) && !jobUrl) {
            return { ...file, status: 'failed', error: 'The page was closed before this file was sent. Add it again.', canRetry: false }
          }
          return { ...file, status: file.status === 'queued' ? 'converting' : file.status, canRetry: !!jobUrl }
        }),
      })
      log('info', 'Restored the results of an earlier visit', { files: run.files.length, stillConverting: running.length })

      for (const file of running) {
        const request = requestFor(file.mode, file.options)
        if (request) enqueue([file.id], request)
        else update([file.id], { status: 'failed', error: 'An API key is needed to look for the result. Enter it and retry.', canRetry: true })
      }
    },
  }
}

function newId(): string {
  // randomUUID is missing on pages without HTTPS
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}
