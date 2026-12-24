import { describe, it, expect, vi, afterEach } from 'vitest'
import { isMarkdownFilename, loadFiles } from './loadFiles'
import { MERGE_LIMITS } from './limits'
import type { MarkdownFile } from './types'

afterEach(() => {
  vi.restoreAllMocks()
})

const md = (name: string, size?: number, type = 'text/markdown', body = `body of ${name}`) => {
  const file = new File([body], name, { type })
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size })
  return file
}
const many = (count: number) => Array.from({ length: count }, (_, i) => md(`f${i}.md`))
const existing = (count: number, size = 1): MarkdownFile[] =>
  many(count).map((_, i) => ({ id: `old-${i}`, file: md(`old${i}.md`, size), content: '' }))
const txt = md('x.txt')
const limit = (n: number) => `Maximum 200 files allowed. ${n} file(s) skipped.`
const notMd = (n: number) => `${n} file(s) skipped because they are not Markdown.`

/** Make reading the named files fail */
function failReading(...names: string[]) {
  const read = FileReader.prototype.readAsText
  return vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(function (this: FileReader, blob: Blob) {
    if (names.includes((blob as File).name)) this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>)
    else read.call(this, blob)
  })
}

it.each([
  ['a.md', true],
  ['a.MARKDOWN', true],
  ['a.mdx', false],
  ['md', false],
])('isMarkdownFilename(%s) is %s', (name, expected) => {
  expect(isMarkdownFilename(name)).toBe(expected)
})

describe('loadFiles', () => {
  it('reads files in order and gives each its own id', async () => {
    const { added, notice, readErrors } = await loadFiles([md('b.md'), md('a.md', undefined, '')], [])

    expect(added.map((f) => f.content)).toEqual(['body of b.md', 'body of a.md'])
    expect(new Set(added.map((f) => f.id)).size).toBe(2)
    expect(notice).toBeNull()
    expect(readErrors).toEqual([])
  })

  it.each([
    [txt, 'x.txt: Not a markdown file'],
    [md('nul.md', undefined, 'text/plain', 'a\0b'), 'nul.md: Not a text file'],
    [md('big.md', MERGE_LIMITS.MAX_FILE_SIZE + 1), 'big.md: File too large (max 500.00 MB)'],
  ])('rejects %# with its reason', async (file, message) => {
    const { added, notice } = await loadFiles([file], [])
    expect(added).toEqual([])
    expect(notice).toEqual({ title: 'A file was not added:', messages: [message] })
  })

  it.each(['application/octet-stream', 'application/pdf'])('goes by the extension, whatever the type (%s)', async (type) => {
    const { added, notice } = await loadFiles([md('a.md', undefined, type)], [])
    expect(added).toHaveLength(1)
    expect(notice).toBeNull()
  })

  it('names binary and unreadable files and adds the rest', async () => {
    failReading('broken.md')
    const binary = md('bin.md', undefined, '', 'PK\0\0')
    const { added, notice } = await loadFiles([binary, md('broken.md'), md('ok.md')], [])

    expect(added.map((f) => f.file.name)).toEqual(['ok.md'])
    expect(notice?.messages).toEqual(['bin.md: Not a text file', 'broken.md: Failed to read file'])
  })

  it('reports what a folder left out', async () => {
    const { notice, readErrors } = await loadFiles([], [], { unreadable: ['x.md'], subfolders: 2 })

    expect(notice?.messages).toEqual([
      'x.md: Failed to read file',
      '2 subfolder(s) skipped. Only files directly inside a folder are added.',
    ])
    expect(readErrors).toEqual(['x.md: Failed to read file'])
  })

  it('attaches the images that came with a file', async () => {
    const file = md('a.md')
    const images = { 'a_images/x.png': new Blob(['x']) }
    const { added } = await loadFiles([file], [], { images: new Map([[file, images]]) })
    expect(added[0].images).toBe(images)
  })

  it('checks the total size before reading', async () => {
    const read = vi.spyOn(FileReader.prototype, 'readAsText')
    const { added, notice } = await loadFiles([md('a.md', 2)], existing(1, MERGE_LIMITS.MAX_TOTAL_SIZE - 1))

    expect(added).toEqual([])
    expect(notice?.messages).toEqual(['a.md: Would exceed total size limit of 500.00 MB'])
    expect(read).not.toHaveBeenCalled()
  })

  it.each([
    ['rejected', txt, 'x.txt: Not a markdown file'],
    ['unreadable', md('broken.md'), 'broken.md: Failed to read file'],
  ])('does not use a slot for a %s file', async (_, bad, message) => {
    failReading('broken.md')
    const { added, notice } = await loadFiles([bad, md('ok.md'), md('late.md')], existing(199))

    expect(added.map((f) => f.file.name)).toEqual(['ok.md'])
    expect(notice?.messages).toEqual([message, limit(1)])
  })

  it('does not count an unreadable file towards the total size', async () => {
    failReading('broken.md')
    const size = MERGE_LIMITS.MAX_TOTAL_SIZE
    const { added } = await loadFiles([md('broken.md', size), md('ok.md', size)], [])
    expect(added.map((f) => f.file.name)).toEqual(['ok.md'])
  })

  it('returns the reason for a failed read separately', async () => {
    failReading('a.md')
    const { notice, readErrors } = await loadFiles([md('a.md')], [])

    expect(notice?.messages).toEqual(['a.md: Failed to read file'])
    expect(readErrors).toEqual(['a.md: Failed to read file - Unknown error'])
  })

  it.each([
    ['one file over the limit', [md('a.md')], 200, 0, 'A file was not added:', [limit(1)]],
    ['several over the limit', many(2), 200, 0, 'Some files were not added:', [limit(2)]],
    ['one not markdown', [], 0, 1, 'A file was not added:', [notMd(1)]],
    ['several not markdown', [], 0, 3, 'Some files were not added:', [notMd(3)]],
    ['all kinds', [txt, md('a.md')], 200, 2, '3 problems with the selected files:', ['x.txt: Not a markdown file', notMd(2), limit(1)]],
  ])('titles the notice for %s', async (_, selected, count, notMarkdown, title, messages) => {
    const { notice } = await loadFiles(selected, existing(count), { notMarkdown })
    expect(notice).toEqual({ title, messages })
  })
})
