/**
 * Keeps the results of a run in the visitor's own browser (IndexedDB), so that a reload or a
 * closed tab doesn't lose them. Never stores PDFs or API keys. Everything here is best effort:
 * where the browser refuses, a run simply lives in memory only.
 */
import { sessionStore } from '@/lib/storage'
import type { MarkerOptions } from '@/lib/marker/types'
import type { ConvertedPdf } from './types'
import type { RunFile } from './run'

/** The free converter keeps finished jobs for the same time */
export const KEEP_MS = 6 * 60 * 60_000

export interface SavedFile extends RunFile {
  /** Where to look for the result of a conversion that was still running */
  jobUrl?: string
  mode: 'free' | 'paid'
  options: MarkerOptions
}

export interface SavedRun {
  id: string
  savedAt: number
  folderName: string | null
  files: SavedFile[]
}

export interface RunStorage {
  /** False when nothing can be saved here */
  saveRun(run: SavedRun): Promise<boolean>
  saveResult(runId: string, fileId: string, result: ConvertedPdf): Promise<boolean>
  /** The latest run that no open tab is using. It then belongs to this tab. */
  takeLatest(): Promise<{ run: SavedRun; results: Map<string, ConvertedPdf> } | null>
  remove(runId: string): Promise<void>
}

/** The run of this tab. Session storage survives a reload and is not shared with other tabs. */
const TAB_RUN_KEY = 'conversionRun'

/** Images as plain bytes: Safari refuses to store Blobs in a private window */
interface SavedResult extends Omit<ConvertedPdf, 'images'> {
  images: Record<string, { type: string; bytes: ArrayBuffer }>
}

const RUNS = 'runs'
const RESULTS = 'results'
/** Safari's storage sometimes never answers. A finished file must not wait for it forever. */
const SAVE_TIMEOUT_MS = 20_000
/** A page that is being reloaded can hold its lock for a moment longer */
const LOCK_RETRY_MS = 500

export function createRunStorage(): RunStorage {
  let database: Promise<IDBDatabase> | undefined
  const releases = new Map<string, () => void>()

  function open(): Promise<IDBDatabase> {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('ilovemd', 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore(RUNS, { keyPath: 'id' })
        // Keys are [run id, file id]
        request.result.createObjectStore(RESULTS)
      }
      request.onsuccess = () => {
        // Another tab wants a newer version or to delete the data
        request.result.onversionchange = () => {
          request.result.close()
          database = undefined
        }
        resolve(request.result)
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('The saved results are in use'))
    })
    database.catch(() => {
      database = undefined
    })
    return database
  }

  async function transact<T>(
    mode: IDBTransactionMode,
    work: (runs: IDBObjectStore, results: IDBObjectStore) => IDBRequest<T> | void
  ): Promise<T> {
    const transaction = (await open()).transaction([RUNS, RESULTS], mode)
    return new Promise((resolve, reject) => {
      const request = work(transaction.objectStore(RUNS), transaction.objectStore(RESULTS))
      transaction.oncomplete = () => resolve(request?.result as T)
      transaction.onabort = () => reject(transaction.error)
    })
  }

  /** Mark a run as in use by this tab, for as long as the tab lives. False if another tab has it. */
  async function claim(runId: string): Promise<boolean> {
    if (releases.has(runId) || !navigator.locks) return true
    return new Promise(resolve => {
      navigator.locks
        .request(`ilovemd-run-${runId}`, { ifAvailable: true }, lock => {
          resolve(!!lock)
          if (lock) return new Promise<void>(release => releases.set(runId, release))
        })
        .catch(() => resolve(true))
    })
  }

  const resultsOf = (runId: string) => IDBKeyRange.bound([runId], [runId, []])

  async function remove(runId: string): Promise<void> {
    try {
      await transact('readwrite', (runs, results) => {
        runs.delete(runId)
        results.delete(resultsOf(runId))
      })
    } catch (error) {
      console.warn('Could not remove saved results:', error)
    }
    releases.get(runId)?.()
    releases.delete(runId)
  }

  async function pack({ images, ...result }: ConvertedPdf): Promise<SavedResult> {
    const entries = Object.entries(images).map(async ([name, image]) =>
      [name, { type: image.type, bytes: await image.arrayBuffer() }] as const
    )
    return { ...result, images: Object.fromEntries(await Promise.all(entries)) }
  }

  function unpack({ images, ...result }: SavedResult): ConvertedPdf {
    const entries = Object.entries(images).map(([name, { type, bytes }]) => [name, new Blob([bytes], { type })])
    return { ...result, images: Object.fromEntries(entries) }
  }

  async function attempt(work: () => Promise<unknown>): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([work(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('The browser storage does not answer')), SAVE_TIMEOUT_MS)
      })])
      return true
    } catch (error) {
      console.warn('Could not save the results in the browser:', error)
      return false
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    saveRun: run => attempt(async () => {
      await claim(run.id)
      sessionStore.setItem(TAB_RUN_KEY, run.id)
      await transact('readwrite', runs => { runs.put(run) })
    }),

    saveResult: (runId, fileId, result) => attempt(async () => {
      const packed = await pack(result)
      await transact('readwrite', (_, results) => { results.put(packed, [runId, fileId]) })
    }),

    async takeLatest() {
      const ownRun = sessionStore.getItem(TAB_RUN_KEY)
      try {
        const all = (await transact<SavedRun[]>('readonly', runs => runs.getAll()))
          // The one this tab had before a reload, then the latest
          .sort((a, b) => Number(b.id === ownRun) - Number(a.id === ownRun) || b.savedAt - a.savedAt)
        const isExpired = (run: SavedRun) => Date.now() - run.savedAt > KEEP_MS
        for (const run of all.filter(isExpired)) {
          if (await claim(run.id)) await remove(run.id)
        }
        for (const run of all.filter(run => !isExpired(run))) {
          if (!(await claim(run.id))) {
            await new Promise(resolve => setTimeout(resolve, LOCK_RETRY_MS))
            if (!(await claim(run.id))) continue
          }
          const results = new Map<string, ConvertedPdf>()
          for (const { id, status } of run.files) {
            if (status !== 'done') continue
            const result = await transact<SavedResult | undefined>('readonly', (_, stored) => stored.get([run.id, id]))
            if (result) results.set(id, unpack(result))
          }
          sessionStore.setItem(TAB_RUN_KEY, run.id)
          return { run, results }
        }
      } catch (error) {
        console.warn('Could not read saved results:', error)
      }
      return null
    },

    remove,
  }
}
