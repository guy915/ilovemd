import { IDBFactory } from 'fake-indexeddb'
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MARKER_CONFIG } from '@/lib/marker/config'
import { createRunStorage, KEEP_MS, type SavedRun } from './savedRun'

function savedRun(id: string, savedAt: number): SavedRun {
  return {
    id,
    savedAt,
    folderName: null,
    files: [{ id: 'a', name: 'a.pdf', outputName: 'a.md', size: 1, status: 'done', imageCount: 0, canRetry: false, downloaded: false, mode: 'free', options: MARKER_CONFIG.DEFAULT_OPTIONS }],
  }
}

/** Saves each run with one result, from tabs that are closed by now */
async function saveAll(...runs: SavedRun[]) {
  for (const run of runs) {
    const storage = createRunStorage()
    await storage.saveRun(run)
    await storage.saveResult(run.id, 'a', { markdown: run.id, images: {} })
  }
  sessionStorage.clear()
}

async function storedCount(store: 'runs' | 'results'): Promise<number> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ilovemd', 1)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  const count = await new Promise<number>(resolve => {
    const request = database.transaction(store).objectStore(store).count()
    request.onsuccess = () => resolve(request.result)
  })
  database.close()
  return count
}

describe('createRunStorage', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    sessionStorage.clear()
  })

  it('gives back the latest run with its results', async () => {
    await saveAll(savedRun('new', Date.now()), savedRun('older', Date.now() - 1000))
    const saved = await createRunStorage().takeLatest()
    expect(saved?.run.id).toBe('new')
    expect(saved?.results.get('a')?.markdown).toBe('new')
  })

  it('gives back the images', async () => {
    const storage = createRunStorage()
    await storage.saveRun(savedRun('a', Date.now()))
    await storage.saveResult('a', 'a', { markdown: '', images: { 'x.png': new Blob(['pixels'], { type: 'image/png' }) } })
    const image = (await createRunStorage().takeLatest())?.results.get('a')?.images['x.png']
    expect(image?.type).toBe('image/png')
    expect(await image?.text()).toBe('pixels')
  })

  it('deletes every expired run, also behind a newer one', async () => {
    const expired = Date.now() - KEEP_MS - 1000
    await saveAll(savedRun('new', Date.now()), savedRun('expired 1', expired), savedRun('expired 2', expired))
    expect((await createRunStorage().takeLatest())?.run.id).toBe('new')
    expect(await storedCount('runs')).toBe(1)
    expect(await storedCount('results')).toBe(1)
  })

  it('removes a run and its results only', async () => {
    await saveAll(savedRun('keep', Date.now()), savedRun('remove', Date.now()))
    await createRunStorage().remove('remove')
    expect(await storedCount('runs')).toBe(1)
    expect((await createRunStorage().takeLatest())?.results.get('a')?.markdown).toBe('keep')
  })

  it('reports that nothing was saved where the browser refuses', async () => {
    vi.stubGlobal('indexedDB', { open: () => { throw new Error('denied') } })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const storage = createRunStorage()
    expect(await storage.saveRun(savedRun('a', Date.now()))).toBe(false)
    expect(await storage.takeLatest()).toBeNull()
  })

  it('stops waiting for a browser storage that never answers', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('indexedDB', { open: () => ({}) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const saved = createRunStorage().saveRun(savedRun('a', Date.now()))
      await vi.advanceTimersByTimeAsync(20_000)
      expect(await saved).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})
