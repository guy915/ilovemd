import { describe, it, expect, vi, afterEach } from 'vitest'
import { readDroppedFiles } from './droppedFiles'

afterEach(() => {
  vi.restoreAllMocks()
})

const fileEntry = (name: string, delay = 0) => ({
  name,
  isFile: true,
  isDirectory: false,
  file: (ok: (f: File) => void) => void setTimeout(() => ok(new File(['x'], name)), delay),
})

/** A directory whose reader hands out the given batches, then an empty one */
const dirEntry = (name: string, ...batches: object[][]) => ({
  name,
  isFile: false,
  isDirectory: true,
  createReader: () => {
    let next = 0
    return { readEntries: (ok: (batch: object[]) => void) => void setTimeout(() => ok(batches[next++] ?? []), 0) }
  },
})

const items = (...entries: (object | null)[]) =>
  entries.map((entry) => ({ webkitGetAsEntry: () => entry })) as unknown as DataTransferItemList

const isPdf = (name: string) => name.endsWith('.pdf')

async function read(...entries: (object | null)[]) {
  const result = await readDroppedFiles(items(...entries), isPdf)!
  return { ...result, files: result.files.map((f) => f.name) }
}

describe('readDroppedFiles', () => {
  it.each([
    ['only files', [fileEntry('a.pdf')]],
    ['nothing', []],
    ['a non-file item', [null]],
  ])('returns null for %s', (_, entries) => {
    expect(readDroppedFiles(items(...entries), isPdf)).toBeNull()
  })

  it('takes every entry before returning', () => {
    const getEntry = vi.fn(() => dirEntry('d'))
    const two = [{ webkitGetAsEntry: getEntry }, { webkitGetAsEntry: getEntry }]
    void readDroppedFiles(two as unknown as DataTransferItemList, isPdf)
    expect(getEntry).toHaveBeenCalledTimes(2)
  })

  it('reads all batches, sorted by name, and counts but does not enter subfolders', async () => {
    const result = await read(
      dirEntry('first', [fileEntry('10.pdf', 20), dirEntry('old', [fileEntry('deep.pdf')])], [fileEntry('2.pdf')]),
      fileEntry('loose.pdf'),
      dirEntry('second', [fileEntry('1.pdf')])
    )
    expect(result).toEqual({
      files: ['2.pdf', '10.pdf', 'loose.pdf', '1.pdf'],
      otherFiles: 0,
      unreadable: [],
      folderName: null,
      subfolders: 1,
    })
  })

  it('names the folder when it is the only thing dropped', async () => {
    expect((await read(dirEntry('papers', [fileEntry('a.pdf')]))).folderName).toBe('papers')
    expect((await read(dirEntry('papers'), fileEntry('a.pdf'))).folderName).toBeNull()
  })

  it('counts other files, but not hidden ones', async () => {
    const result = await read(
      dirEntry('d', [fileEntry('pic.png'), fileEntry('.DS_Store'), fileEntry('a.pdf')]),
      fileEntry('notes.txt'),
      fileEntry('.hidden')
    )
    expect(result).toMatchObject({ files: ['a.pdf'], otherFiles: 2 })
  })

  it('names what it could not read and carries on', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const brokenFile = {
      ...fileEntry('broken.pdf'),
      file: (_: unknown, fail: (e: Error) => void) => fail(new Error('nope')),
    }
    const throwingFile = {
      ...fileEntry('throws.pdf'),
      file: () => {
        throw new Error('nope')
      },
    }
    const brokenFolder = {
      ...dirEntry('locked'),
      createReader: () => ({ readEntries: (_: unknown, fail: (e: Error) => void) => fail(new Error('nope')) }),
    }
    const result = await read(brokenFolder, dirEntry('d', [brokenFile, throwingFile, fileEntry('ok.pdf')]))

    expect(result.files).toEqual(['ok.pdf'])
    expect(result.unreadable).toEqual(['locked', 'broken.pdf', 'throws.pdf'])
  })
})
