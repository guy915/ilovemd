import { describe, it, expect } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { LogProvider } from '@/features/diagnostics/LogContext'
import { useFileSelection } from './useFileSelection'

const pdf = (name: string) => new File(['%PDF-'], name, { lastModified: 1 })
const setup = () => renderHook(() => useFileSelection(), { wrapper: LogProvider }).result

describe('useFileSelection', () => {
  it('removes one file and keeps the names of the others', () => {
    const result = setup()
    const first = pdf('a.pdf')
    const second = new File(['%PDF-1'], 'a.pdf', { lastModified: 1 })
    act(() => void result.current.addFiles([first, second], { fromFolder: false }))

    act(() => result.current.removeFile(first))

    expect(result.current.files).toEqual([second])
    expect([...result.current.filenameMap]).toEqual([[second, 'a (1).md']])
  })

  it('forgets the folder name once the last file is removed', () => {
    const result = setup()
    const file = pdf('a.pdf')
    act(() => void result.current.addFiles([file], { fromFolder: true, folderName: 'papers' }))
    expect(result.current.folderName).toBe('papers')

    act(() => result.current.removeFile(file))

    expect(result.current.folderName).toBeNull()
    expect(result.current.files).toEqual([])
  })

  it('does not lose files added twice before a render', () => {
    const result = setup()
    act(() => {
      result.current.addFiles([pdf('a.pdf')], { fromFolder: false })
      result.current.addFiles([pdf('b.pdf')], { fromFolder: false })
    })
    expect(result.current.files.map(f => f.name)).toEqual(['a.pdf', 'b.pdf'])
  })
})
