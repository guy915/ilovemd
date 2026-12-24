import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { MERGE_LIMITS } from '../limits'
import { useMergeFiles } from './useMergeFiles'

vi.mock('@/features/diagnostics/LogContext', () => {
  const logs = { addLog: () => {} }
  return { useLogs: () => logs }
})

const md = (name: string, size?: number) => {
  const file = new File([name], name)
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size })
  return file
}

function setup() {
  const view = renderHook(() => useMergeFiles())
  const hook = () => view.result.current
  return {
    hook,
    names: () => hook().files.map((f) => f.file.name),
    add: (...files: (string | File)[]) =>
      act(() => hook().addFiles(files.map((f) => (typeof f === 'string' ? md(f) : f)))),
    remove: (name: string) => act(() => hook().removeFile(hook().files.find((f) => f.file.name === name)!.id)),
    clear: () => act(() => hook().clearAll()),
    undo: () => act(async () => hook().undo()),
  }
}

describe('undo', () => {
  it('has nothing to undo at first', async () => {
    const t = setup()
    await t.add('a.md')
    await t.undo()

    expect(t.hook().lastRemoved).toBeNull()
    expect(t.names()).toEqual(['a.md'])
  })

  it('puts a removed file back in place, once, with its images', async () => {
    const t = setup()
    const file = md('b.md')
    const images = { 'x.png': new Blob(['x']) }
    await t.add('a.md')
    await act(() => t.hook().addFiles([file], { images: new Map([[file, images]]) }))
    await t.add('c.md')

    await t.remove('b.md')
    expect(t.hook().lastRemoved).toEqual({ count: 1 })
    await t.undo()
    await t.undo()

    expect(t.names()).toEqual(['a.md', 'b.md', 'c.md'])
    expect(t.hook().files[1].images).toBe(images)
    expect(t.hook().lastRemoved).toBeNull()
  })

  it('restores only the latest removal', async () => {
    const t = setup()
    await t.add('a.md', 'b.md')
    await t.remove('a.md')
    await t.remove('b.md')
    await t.undo()

    expect(t.names()).toEqual(['b.md'])
  })

  it('survives adding and reordering', async () => {
    const t = setup()
    await t.add('a.md', 'b.md', 'c.md')
    await t.remove('b.md')
    await t.add('d.md')
    act(() => t.hook().reorderFile(t.hook().files[2], 0))
    await t.undo()

    expect(t.names()).toEqual(['d.md', 'b.md', 'a.md', 'c.md'])
  })

  it('brings back everything after Clear All, with its sort, keeping newer files', async () => {
    const t = setup()
    await t.add('b.md', 'a.md')
    act(() => t.hook().toggleSort())
    await t.clear()
    expect(t.hook().lastRemoved).toEqual({ count: 2 })
    await t.undo()

    expect(t.names()).toEqual(['a.md', 'b.md'])
    expect(t.hook().sortMode).toBe('alphabetical')

    await t.clear()
    await t.add('z.md')
    await t.undo()

    expect(t.names()).toEqual(['a.md', 'b.md', 'z.md'])
    expect(t.hook().sortMode).toBe('none')
  })

  it('restores as many as fit under the file limit and names the rest', async () => {
    const t = setup()
    await t.add('a.md', 'b.md', 'c.md')
    await t.clear()
    await t.add(...Array.from({ length: MERGE_LIMITS.MAX_FILES - 1 }, (_, i) => `f${i}.md`))
    await t.undo()

    expect(t.names()).toHaveLength(MERGE_LIMITS.MAX_FILES)
    expect(t.names()[0]).toBe('a.md')
    expect(t.hook().notice?.title).toBe('Not everything was restored:')
    expect(t.hook().notice?.messages).toEqual([
      'b.md: Would exceed the limit of 200 files and 500.00 MB',
      'c.md: Would exceed the limit of 200 files and 500.00 MB',
    ])
  })

  it('respects the size limit, also against an upload still loading', async () => {
    const t = setup()
    await t.add(md('big.md', MERGE_LIMITS.MAX_TOTAL_SIZE))
    await t.clear()
    await act(async () => {
      const loading = t.hook().addFiles([md('new.md')])
      t.hook().undo()
      await loading
    })

    expect(t.names()).toEqual(['new.md'])
    expect(t.hook().notice?.messages).toHaveLength(1)
  })
})
