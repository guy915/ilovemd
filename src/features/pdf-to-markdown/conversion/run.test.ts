import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MARKER_CONFIG } from '@/lib/marker/config'
import type { MarkerOptions, MarkerPollResponse } from '@/lib/marker/types'
import { ConversionError, DAMAGED_PDF_ERROR, ENCRYPTED_PDF_ERROR, NO_TEXT_FOUND_ERROR } from './errors'
import { createConversionRun, type RunRequest } from './run'
import type { RunStorage, SavedFile, SavedRun } from './savedRun'
import type { BatchPolicy, ConversionJob, ConversionService, ConvertedPdf } from './types'

const options: MarkerOptions = { ...MARKER_CONFIG.DEFAULT_OPTIONS }
const MINUTE = 60_000
const HOUR = 60 * MINUTE

const pdf = (name: string, content = '%PDF-1.7') => new File([content], name, { type: 'application/pdf' })
const done = (markdown = '# ok'): MarkerPollResponse => ({ success: true, status: 'complete', markdown })
const processing: MarkerPollResponse = { success: true, status: 'processing' }
const jobFailed = (error: string): MarkerPollResponse => ({ success: true, status: 'error', error })
const network = () => new ConversionError('No connection', { network: true })
const limit = (retryAfterMs: number) => new ConversionError('Hourly limit', { status: 429, retryAfterMs })
const wrongKey = () => new ConversionError('Wrong key', { status: 401, stopsRun: true })
const busy = () => new ConversionError('Busy', { status: 503 })
const never = () => new Promise<never>(() => {})

/** A service whose behaviour per file and attempt is set through `on` */
function fakeService(batch: Partial<BatchPolicy> = {}, mode: 'free' | 'paid' = 'free') {
  const submits: string[] = []
  const resumed: string[] = []
  const cancelled: string[] = []
  const on = {
    submit: async (_name: string, _attempt: number): Promise<void> => {},
    poll: async (_name: string, _attempt: number): Promise<MarkerPollResponse> => done(),
  }
  const job = (url: string): ConversionJob => {
    const [, name, attempt] = url.split(':')
    return {
      url,
      poll: () => on.poll(name, Number(attempt)),
      cancel: async () => void cancelled.push(name),
    }
  }
  const service: ConversionService = {
    mode,
    name: 'Fake',
    initialDelayMs: 0,
    batch: { maxConcurrent: 10, maxRetries: 3, ...batch },
    async submit(file) {
      submits.push(file.name)
      const attempt = submits.filter(name => name === file.name).length
      await on.submit(file.name, attempt)
      return job(`job:${file.name}:${attempt}`)
    },
    resume(url) {
      resumed.push(url)
      return job(url)
    },
  }
  return { service, on, submits, resumed, cancelled, request: { service, options } as RunRequest }
}

function memoryStorage({ broken = false } = {}) {
  const runs = new Map<string, SavedRun>()
  const results = new Map<string, Map<string, ConvertedPdf>>()
  const storage: RunStorage = {
    async saveRun(run) {
      if (!broken) runs.set(run.id, structuredClone(run))
      return !broken
    },
    async saveResult(runId, fileId, result) {
      if (!broken) results.set(runId, (results.get(runId) ?? new Map()).set(fileId, result))
      return !broken
    },
    async takeLatest() {
      const run = [...runs.values()].at(-1)
      return run ? { run: structuredClone(run), results: new Map(results.get(run.id)) } : null
    },
    async remove(runId) {
      runs.delete(runId)
      results.delete(runId)
    },
  }
  return { storage, runs, results }
}

const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

function setup(batch: Partial<BatchPolicy> = {}, store = memoryStorage()) {
  const fake = fakeService(batch)
  const run = createConversionRun(store.storage)
  const file = (name: string) => run.getState().files.find(f => f.name === name)!
  const statuses = () => run.getState().files.map(f => f.status)
  const start = (...names: (string | File)[]) =>
    run.start(names.map(n => (typeof n === 'string' ? pdf(n) : n)), null, fake.request)
  /** Let time pass until the run ends, or give up (then the assertions show what is stuck) */
  async function finish(maxMs = 10 * MINUTE) {
    await advance()
    for (let t = 0; t < maxMs && run.getState().phase !== 'finished'; t += 1000) await advance(1000)
  }
  return { ...fake, ...store, run, file, statuses, start, finish }
}

function goOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
  if (online) window.dispatchEvent(new Event('online'))
}

const asksBeforeUnload = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

let runs: ReturnType<typeof createConversionRun>[] = []

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error')
})

afterEach(async () => {
  runs.forEach(run => run.clear())
  runs = []
  await vi.advanceTimersByTimeAsync(0)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

/** `setup`, and clear the run after the test so that no listener stays */
function make(...args: Parameters<typeof setup>) {
  const s = setup(...args)
  runs.push(s.run)
  return s
}

describe('one bad file', () => {
  const unreadable = () => {
    const file = pdf('bad.pdf')
    Object.defineProperty(file, 'slice', { value: () => ({ arrayBuffer: () => Promise.reject(new Error('gone')) }) })
    return file
  }

  it.each([
    ['empty', () => pdf('bad.pdf', ''), 'empty'],
    ['not a PDF', () => pdf('bad.pdf', 'hello'), DAMAGED_PDF_ERROR],
    ['unreadable', unreadable, 'could not be read'],
  ])('%s: is never sent, and the others finish', async (_name, bad, message) => {
    const s = make()
    s.start('a.pdf', bad(), 'c.pdf')
    await s.finish()
    expect(s.statuses()).toEqual(['done', 'failed', 'done'])
    expect(s.file('bad.pdf')).toMatchObject({ canRetry: false, error: expect.stringContaining(message) })
    expect(s.submits).toEqual(['a.pdf', 'c.pdf'])
  })

  it.each([
    ['damaged', jobFailed('Failed to load document (PDFium: Data format error).'), DAMAGED_PDF_ERROR],
    ['password', jobFailed('Incorrect password error'), ENCRYPTED_PDF_ERROR],
    ['blank', done(''), NO_TEXT_FOUND_ERROR],
  ])('%s: is converted once, and the others finish', async (_name, response, message) => {
    const s = make()
    s.on.poll = async name => (name === 'bad.pdf' ? response : done())
    s.start('a.pdf', 'bad.pdf', 'c.pdf')
    await s.finish()
    expect(s.statuses()).toEqual(['done', 'failed', 'done'])
    expect(s.file('bad.pdf')).toMatchObject({ canRetry: false, error: expect.stringContaining(message) })
    expect(s.submits).toHaveLength(3)
  })
})

describe('retries', () => {
  it('sends again after a 503, at most maxRetries more times', async () => {
    const s = make({ maxRetries: 2 })
    s.on.submit = async (name, attempt) => {
      if (name === 'a.pdf' || attempt < 3) throw busy()
    }
    s.start('a.pdf', 'b.pdf')
    await s.finish()
    expect(s.submits.filter(n => n === 'a.pdf')).toHaveLength(3)
    expect(s.file('a.pdf')).toMatchObject({ status: 'failed', canRetry: true })
    expect(s.file('b.pdf').status).toBe('done')
  })

  it('converts an accepted job that fails only once more', async () => {
    const s = make()
    s.on.poll = async () => jobFailed('CUDA out of memory')
    s.start('a.pdf')
    await s.finish()
    expect(s.submits).toHaveLength(2)
    expect(s.file('a.pdf')).toMatchObject({ status: 'failed', canRetry: true })
  })

  // BUG: convert() starts its counters at zero again after a rate-limit putBack
  it('converts a failing job only once more even when a limit came in between', async () => {
    const s = make()
    s.on.submit = async (_name, attempt) => {
      if (attempt === 2) throw limit(MINUTE)
    }
    s.on.poll = async () => jobFailed('CUDA out of memory')
    s.start('a.pdf')
    await s.finish()
    expect(s.submits).toHaveLength(3) // accepted, refused by the limit, accepted
  })

  it('retries one failed file while others run, and after the run', async () => {
    const s = make()
    let release = () => {}
    s.on.submit = async (name, attempt) => {
      if (name === 'a.pdf' && attempt < 3) throw new ConversionError('No', { retryable: false })
      if (name === 'b.pdf') await new Promise<void>(resolve => (release = resolve))
    }
    s.start('a.pdf', 'b.pdf')
    await advance()
    s.run.retry([s.file('a.pdf').id], s.request)
    await advance()
    expect(s.statuses()).toEqual(['failed', 'uploading'])
    release()
    await s.finish()
    expect(s.statuses()).toEqual(['failed', 'done'])
    s.run.retry(undefined, s.request)
    expect(s.run.getState().phase).toBe('running')
    await s.finish()
    expect(s.statuses()).toEqual(['done', 'done'])
    expect(s.submits.filter(n => n === 'b.pdf')).toHaveLength(1)
  })

  it('forgets the old job when retried with another service', async () => {
    const s = make()
    s.on.poll = async () => { throw network() }
    s.start('a.pdf')
    await s.finish()
    expect(s.file('a.pdf')).toMatchObject({ status: 'failed', canRetry: true })

    const paid = fakeService({}, 'paid')
    s.run.retry(undefined, paid.request)
    await s.finish()
    expect(paid.resumed).toEqual([])
    expect(paid.submits).toEqual(['a.pdf'])
    expect(s.file('a.pdf').status).toBe('done')
  })

  it('looks for the kept job again when retried with the same service', async () => {
    const s = make()
    s.on.poll = async () => { throw network() }
    s.start('a.pdf')
    await s.finish()
    s.on.poll = async () => done()
    s.run.retry(undefined, s.request)
    await s.finish()
    expect(s.resumed).toEqual(['job:a.pdf:1'])
    expect(s.submits).toHaveLength(1)
    expect(s.file('a.pdf').status).toBe('done')
  })
})

describe('problems every file would have', () => {
  it('stops the queue on a wrong key: running files finish, the rest can be retried', async () => {
    const s = make({ maxConcurrent: 2 })
    s.on.submit = async name => {
      if (name === 'a.pdf') throw wrongKey()
    }
    s.on.poll = async () => (Date.now() < start + 5000 ? processing : done())
    const start = Date.now()
    s.start('a.pdf', 'b.pdf', 'c.pdf', 'd.pdf')
    await s.finish()
    expect(s.statuses()).toEqual(['failed', 'done', 'failed', 'failed'])
    expect(s.submits).toEqual(['a.pdf', 'b.pdf'])
    expect(s.run.getState().files.filter(f => f.status === 'failed').every(f => f.canRetry)).toBe(true)
    expect(s.run.getState().notice).toBe('Wrong key')
  })

  it('waits for an hourly limit and goes on by itself', async () => {
    const s = make({ maxConcurrent: 1 })
    s.on.submit = async (_name, attempt) => {
      if (s.submits.length === 2 && attempt === 1) throw limit(HOUR)
    }
    const startedAt = Date.now()
    s.start('a.pdf', 'b.pdf', 'c.pdf')
    await advance()
    expect(s.run.getState().pause).toEqual({ reason: 'rate-limit', until: startedAt + HOUR, short: false })
    await advance(HOUR - 1000)
    expect(s.submits).toEqual(['a.pdf', 'b.pdf'])
    expect(s.statuses()).toEqual(['done', 'queued', 'queued'])
    await advance(1000)
    await s.finish()
    expect(s.statuses()).toEqual(['done', 'done', 'done'])
    expect(s.run.getState().pause).toBeNull()
  })

  it('marks a short wait, which is not the hourly limit', async () => {
    const s = make({ maxConcurrent: 1 })
    s.on.submit = async (_name, attempt) => {
      if (attempt === 1) throw limit(5000)
    }
    s.start('a.pdf')
    await advance()
    expect(s.run.getState().pause).toMatchObject({ reason: 'rate-limit', short: true })
    await advance(5000)
    await s.finish()
    expect(s.statuses()).toEqual(['done'])
  })

  it('pauses while offline, then goes on', async () => {
    const s = make({ maxConcurrent: 1 })
    s.on.submit = async (_name, attempt) => {
      if (attempt === 1 && s.submits.length === 1) {
        goOnline(false)
        throw network()
      }
    }
    s.start('a.pdf', 'b.pdf')
    await advance(HOUR)
    expect(s.run.getState().pause).toEqual({ reason: 'offline' })
    expect(s.submits).toEqual(['a.pdf'])
    goOnline(true)
    await s.finish()
    expect(s.statuses()).toEqual(['done', 'done'])
    expect(s.submits).toEqual(['a.pdf', 'a.pdf', 'b.pdf'])
  })

  it('never sends an accepted job twice because of being offline', async () => {
    const s = make()
    let offline = true
    s.on.poll = async () => {
      if (!offline) return done()
      goOnline(false)
      throw network()
    }
    s.start('a.pdf')
    await advance(HOUR)
    expect(s.file('a.pdf').status).toBe('converting')
    offline = false
    goOnline(true)
    await s.finish()
    expect(s.file('a.pdf').status).toBe('done')
    expect(s.submits).toHaveLength(1)
  })

  it('gives up after 3 minutes on a file that never gets through, and goes on with the others', async () => {
    const s = make({ maxConcurrent: 1 })
    s.on.submit = async name => {
      if (name === 'a.pdf') throw network()
    }
    s.start('a.pdf', 'b.pdf')
    await advance(3 * MINUTE - 1000)
    expect(s.statuses()).toEqual(['uploading', 'queued'])
    await s.finish()
    expect(s.statuses()).toEqual(['failed', 'done'])
    expect(s.file('a.pdf').canRetry).toBe(true)
  })

  // BUG: only a successful submit or status check lifts the offline pause (queue.pause(Infinity)).
  // A file that leaves in any other way keeps the queue paused for ever.
  it.each([
    ['the service then refuses it', async (s: ReturnType<typeof setup>) => {
      s.on.submit = async (name, attempt) => {
        if (name === 'a.pdf') throw attempt === 1 ? network() : new ConversionError('No', { retryable: false })
      }
    }],
    ['its status check gives up', async (s: ReturnType<typeof setup>) => {
      s.on.poll = async name => {
        if (name === 'a.pdf') throw network()
        return done()
      }
    }],
  ])('goes on with the others after a lost connection, when %s', async (_name, arrange) => {
    const s = make({ maxConcurrent: 1 })
    await arrange(s)
    s.start('a.pdf', 'b.pdf')
    await s.finish()
    expect(s.statuses()).toEqual(['failed', 'done'])
  })
})

describe('requests that hang, and sleep', () => {
  it('ends a submit that never answers', async () => {
    const s = make({ maxRetries: 0 })
    s.on.submit = never
    s.start('a.pdf')
    await s.finish()
    expect(s.file('a.pdf')).toMatchObject({ status: 'failed', error: 'Sending the file took too long.' })
  })

  it('ends status checks that never answer', async () => {
    const s = make()
    s.on.poll = never
    s.start('a.pdf')
    await s.finish(HOUR)
    expect(s.file('a.pdf')).toMatchObject({ status: 'failed', canRetry: true })
    expect(s.submits).toHaveLength(1)
  })

  it('asks once more after three hours of sleep, and takes the result', async () => {
    const s = make()
    let ready = false
    s.on.poll = async () => (ready ? done() : processing)
    s.start('a.pdf')
    await advance(5000)
    ready = true
    vi.setSystemTime(Date.now() + 3 * HOUR)
    await s.finish()
    expect(s.file('a.pdf').status).toBe('done')
    expect(s.submits).toHaveLength(1)
  })
})

describe('cancel and clear', () => {
  it('keeps finished files and cancels the jobs at the service', async () => {
    const s = make({ maxConcurrent: 2 })
    s.on.poll = async name => (name === 'a.pdf' ? done() : processing)
    s.start('a.pdf', 'b.pdf', 'c.pdf', 'd.pdf')
    await advance(1000)
    s.run.cancel()
    await s.finish()
    expect(s.statuses()).toEqual(['done', 'cancelled', 'cancelled', 'cancelled'])
    expect(s.cancelled.sort()).toEqual(['b.pdf', 'c.pdf'])
    expect(s.run.getResults()).toHaveLength(1)
    expect(s.run.getState().files.slice(1).every(f => f.canRetry)).toBe(true)
  })

  it('cancels a job that is accepted after the cancel', async () => {
    const s = make()
    let release = () => {}
    s.on.submit = () => new Promise<void>(resolve => (release = resolve))
    s.start('a.pdf')
    await advance()
    s.run.cancel()
    await s.finish()
    expect(s.statuses()).toEqual(['cancelled'])
    release()
    await advance()
    expect(s.cancelled).toEqual(['a.pdf'])
    expect(s.statuses()).toEqual(['cancelled'])
  })

  it.each([
    ['a limit', () => limit(HOUR), false],
    ['being offline', network, true],
  ])('ends a run that is paused for %s', async (_name, error, offline) => {
    const s = make()
    s.on.submit = async () => {
      if (offline) goOnline(false)
      throw error()
    }
    s.start('a.pdf', 'b.pdf')
    await advance(1000)
    s.run.cancel()
    await advance()
    expect(s.run.getState()).toMatchObject({ phase: 'finished', pause: null })
    expect(s.statuses()).toEqual(['cancelled', 'cancelled'])
  })

  it('leaves nothing behind after clear, and nothing comes back', async () => {
    const s = make()
    s.on.poll = async name => (name === 'a.pdf' ? done() : processing)
    s.start('a.pdf', 'b.pdf')
    await advance(1000)
    s.run.clear()
    await advance(HOUR)
    expect(s.run.getState()).toMatchObject({ phase: 'idle', files: [], pause: null })
    expect(s.run.getResults()).toEqual([])
    expect(s.runs.size).toBe(0)
    expect(s.results.size).toBe(0)
    expect(s.cancelled).toEqual(['b.pdf'])
    expect(asksBeforeUnload()).toBe(false)
  })
})

describe('start, results and storage', () => {
  it('keeps finished files that were not downloaded, with unique names', async () => {
    const s = make()
    s.start('a.pdf', 'b.pdf')
    await s.finish()
    s.run.markDownloaded([s.file('b.pdf').id])
    s.start('a.pdf', 'b.pdf')
    await s.finish()
    expect(s.run.getState().files.map(f => f.outputName)).toEqual(['a.md', 'a (1).md', 'b.md'])
    expect(s.run.getResults().map(r => r.name)).toEqual(['a.md', 'a (1).md', 'b.md'])
    expect(s.runs.size).toBe(1)
    expect([...s.results.values()][0].size).toBe(3)
  })

  it('gives results in the order of the files, or only the chosen ones', async () => {
    const s = make()
    s.on.poll = async name => (name === 'a.pdf' && Date.now() < from + 4000 ? processing : done(`# ${name}`))
    const from = Date.now()
    s.start('a.pdf', 'b.pdf')
    await s.finish()
    expect(s.run.getResults().map(r => r.markdown)).toEqual(['# a.pdf', '# b.pdf'])
    expect(s.run.getResults([s.file('b.pdf').id]).map(r => r.name)).toEqual(['b.md'])
  })

  it('still gives results when storage always fails', async () => {
    const s = make({}, memoryStorage({ broken: true }))
    s.start('a.pdf')
    await s.finish()
    expect(s.file('a.pdf').status).toBe('done')
    expect(s.run.getResults()).toHaveLength(1)
  })

  it('asks before leaving only while a PDF is not sent yet', async () => {
    const s = make()
    let release = () => {}
    s.on.submit = () => new Promise<void>(resolve => (release = resolve))
    s.on.poll = async () => (Date.now() < from + 4000 ? processing : done())
    const from = Date.now()
    expect(asksBeforeUnload()).toBe(false)
    s.start('a.pdf')
    await advance()
    expect(asksBeforeUnload()).toBe(true)
    release()
    await advance()
    expect(asksBeforeUnload()).toBe(false)
    await s.finish()
    expect(asksBeforeUnload()).toBe(false)
  })

  // BUG: the beforeunload listener is removed when the run ends, though unsaved results would be lost
  it('asks before leaving a finished run whose results could not be saved', async () => {
    const s = make({}, memoryStorage({ broken: true }))
    s.start('a.pdf')
    await s.finish()
    expect(asksBeforeUnload()).toBe(true)
  })

  it('gives subscribers snapshots that never change', async () => {
    const s = make()
    const seen: [object, string][] = []
    const unsubscribe = s.run.subscribe(() => seen.push([s.run.getState(), JSON.stringify(s.run.getState())]))
    s.start('a.pdf', 'b.pdf')
    await s.finish()
    expect(seen.length).toBeGreaterThan(3)
    for (const [state, then] of seen) expect(JSON.stringify(state)).toBe(then)
    unsubscribe()
    const count = seen.length
    s.run.clear()
    expect(seen).toHaveLength(count)
  })
})

describe('restore', () => {
  const saved = (id: string, change: Partial<SavedFile> = {}): SavedFile => ({
    id,
    name: `${id}.pdf`,
    outputName: `${id}.md`,
    size: 10,
    status: 'done',
    canRetry: false,
    imageCount: 0,
    downloaded: false,
    mode: 'free',
    options,
    ...change,
  })

  async function restored(files: SavedFile[], { withResults = [] as string[], key = true, batch = {} as Partial<BatchPolicy>, savedAt = Date.now() } = {}) {
    const s = make(batch)
    await s.storage.saveRun({ id: 'old', savedAt, folderName: 'docs', files })
    for (const id of withResults) await s.storage.saveResult('old', id, { markdown: id, images: {} })
    await s.run.restore(() => (key ? s.request : null))
    return s
  }

  it('brings back finished, running and unsent files', async () => {
    const s = await restored([
      saved('finished'),
      saved('running', { status: 'converting', jobUrl: 'job:running.pdf:1' }),
      saved('unsent', { status: 'queued' }),
      saved('lost'),
    ], { withResults: ['finished'] })
    expect(s.run.getState()).toMatchObject({ restored: true, folderName: 'docs' })
    await s.finish()
    expect(s.statuses()).toEqual(['done', 'done', 'failed', 'failed'])
    expect(s.file('unsent.pdf')).toMatchObject({ canRetry: false, error: expect.stringContaining('before this file was sent') })
    expect(s.file('lost.pdf')).toMatchObject({ canRetry: false, error: expect.stringContaining('lost') })
    expect(s.resumed).toEqual(['job:running.pdf:1'])
    expect(s.submits).toEqual([])
    expect(s.run.getResults().map(r => r.name)).toEqual(['finished.md', 'running.md'])
  })

  it('needs a key to look for a paid result, and finds it with a retry', async () => {
    const s = await restored(
      [saved('a', { status: 'converting', jobUrl: 'job:a.pdf:1', mode: 'paid' })],
      { key: false }
    )
    expect(s.file('a.pdf')).toMatchObject({ status: 'failed', canRetry: true, error: expect.stringContaining('API key') })
    const paid = fakeService({}, 'paid')
    s.run.retry(undefined, paid.request)
    await s.finish()
    expect(paid.resumed).toEqual(['job:a.pdf:1'])
    expect(s.file('a.pdf').status).toBe('done')
  })

  // BUG: enqueue() drops jobUrl when the mode differs, even when there is no File to send instead
  it('does not lose a paid job when retried in free mode', async () => {
    const s = await restored(
      [saved('a', { status: 'converting', jobUrl: 'job:a.pdf:1', mode: 'paid' })],
      { key: false }
    )
    s.run.retry(undefined, s.request)
    await s.finish()
    const paid = fakeService({}, 'paid')
    s.run.retry(undefined, paid.request)
    await s.finish()
    expect(s.file('a.pdf').status).toBe('done')
  })

  // BUG: restore() resumes only status 'converting'. A file saved as 'queued' with a jobUrl (which
  // restore itself produces while resumed jobs wait for their turn) stays 'queued' for ever.
  it('resumes a job that was waiting for its turn when the page closed', async () => {
    const s = await restored([saved('a', { status: 'queued', jobUrl: 'job:a.pdf:1' })])
    await advance(MINUTE)
    expect(s.file('a.pdf').status).toBe('done')
  })

  // The same bug, as it happens: more resumed jobs than run at once, and a second reload
  it('can be reloaded twice while several jobs are resumed', async () => {
    const first = make({ maxConcurrent: 1 })
    first.on.poll = async () => processing
    const running = ['a', 'b'].map(id => saved(id, { status: 'converting', jobUrl: `job:${id}.pdf:1` }))
    await first.storage.saveRun({ id: 'old', savedAt: Date.now(), folderName: null, files: running })
    await first.run.restore(() => first.request)
    await advance()
    expect(first.statuses()).toEqual(['converting', 'queued'])

    const second = make({}, { storage: first.storage, runs: first.runs, results: first.results })
    await second.run.restore(() => second.request)
    await second.finish()
    expect(second.statuses()).toEqual(['done', 'done'])
  })

  it('keeps a run whose download just started, in case it went wrong', async () => {
    const s = await restored([saved('a', { downloaded: true })])
    expect(s.run.getState().files).toHaveLength(1)
  })

  it('removes a run that was downloaded completely', async () => {
    const files = [saved('a', { downloaded: true }), saved('b', { status: 'failed' })]
    const s = await restored(files, { savedAt: Date.now() - HOUR })
    expect(s.run.getState()).toMatchObject({ phase: 'idle', files: [] })
    expect(s.runs.size).toBe(0)
  })

  it('leaves a run alone that started before restore finished', async () => {
    const s = make()
    await s.storage.saveRun({ id: 'old', savedAt: Date.now(), folderName: null, files: [saved('old')] })
    const restoring = s.run.restore(() => s.request)
    s.start('new.pdf')
    await restoring
    await s.finish()
    expect(s.run.getState().files.map(f => f.name)).toEqual(['new.pdf'])
    expect(s.run.getState().restored).toBe(false)
  })
})
