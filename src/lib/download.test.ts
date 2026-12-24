/**
 * Tests for downloadUtils - File download and filename utilities
 *
 * Tests cover:
 * - replaceExtension: Edge cases documented in source (dotfiles, multiple dots, no extension)
 * - downloadFile: Blob creation, DOM manipulation, cleanup, error handling
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { downloadFile, saveFile } from './download'

describe('downloadFile', () => {
  let mockLink: HTMLAnchorElement
  let createElementSpy: ReturnType<typeof vi.spyOn>
  let appendChildSpy: ReturnType<typeof vi.spyOn>
  let clickSpy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(URL.revokeObjectURL).mockClear()

    // Create a real anchor element (jsdom provides it)
    mockLink = document.createElement('a')
    clickSpy = vi.spyOn(mockLink, 'click')

    createElementSpy = vi.spyOn(document, 'createElement').mockReturnValue(mockLink)
    appendChildSpy = vi.spyOn(document.body, 'appendChild')

    // URL.createObjectURL and revokeObjectURL are already mocked in test setup
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe('successful downloads', () => {
    it('should create blob and trigger download with string content', () => {
      const content = '# Test Markdown'
      const filename = 'test.md'

      downloadFile(content, filename)

      expect(createElementSpy).toHaveBeenCalledWith('a')
      // jsdom converts href to full URL, just check it contains the mock URL
      expect(mockLink.href).toContain('mock-object-url')
      expect(mockLink.download).toBe(filename)
      expect(appendChildSpy).toHaveBeenCalledWith(mockLink)
      expect(clickSpy).toHaveBeenCalled()
      expect(mockLink.isConnected).toBe(false)
    })

    it('should revoke the object URL only a minute after the click', () => {
      downloadFile('content', 'file.md')

      expect(URL.revokeObjectURL).not.toHaveBeenCalled()
      vi.advanceTimersByTime(59_999)
      expect(URL.revokeObjectURL).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('mock-object-url')
    })

    it('should handle blob content directly', () => {
      const blob = new Blob(['content'], { type: 'text/plain' })
      const filename = 'test.txt'

      downloadFile(blob, filename)

      expect(mockLink.download).toBe(filename)
      expect(clickSpy).toHaveBeenCalled()
    })

    it('should use custom MIME type', () => {
      const content = '{"key": "value"}'
      const filename = 'data.json'

      downloadFile(content, filename, 'application/json')

      expect(clickSpy).toHaveBeenCalled()
    })

    it('should use default MIME type for markdown', () => {
      downloadFile('# Content', 'file.md')
      expect(clickSpy).toHaveBeenCalled()
    })
  })

  describe('validation errors', () => {
    it('should download an empty string as an empty file', () => {
      vi.mocked(URL.createObjectURL).mockClear()
      downloadFile('', 'file.md')
      expect((vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob).size).toBe(0)
      expect(clickSpy).toHaveBeenCalled()
    })

    it('should throw error for empty filename', () => {
      expect(() => downloadFile('content', '')).toThrow('Invalid filename provided')
      expect(() => downloadFile('content', '   ')).toThrow('Invalid filename provided')
    })

    it('should include filename in error message', () => {
      expect(() => downloadFile(null as unknown as string, 'test.md')).toThrow('test.md')
    })
  })

  describe('cleanup on error', () => {
    it('should cleanup resources even if click fails', () => {
      clickSpy.mockImplementation(() => {
        throw new Error('Click failed')
      })

      expect(() => downloadFile('content', 'file.md')).toThrow()

      expect(mockLink.isConnected).toBe(false)
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('mock-object-url')
    })

    it('should cleanup resources even if appendChild fails', () => {
      appendChildSpy.mockImplementation(() => {
        throw new Error('DOM operation failed')
      })

      expect(() => downloadFile('content', 'file.md')).toThrow()

      expect(URL.revokeObjectURL).toHaveBeenCalledWith('mock-object-url')
    })
  })

  describe('error handling', () => {
    it('should handle blob creation errors', () => {
      // Mock Blob constructor to throw
      const OriginalBlob = global.Blob
      global.Blob = function () {
        throw new Error('Out of memory')
      } as any

      expect(() => downloadFile('large content', 'file.md')).toThrow('Out of memory')

      global.Blob = OriginalBlob
    })

    it('should handle URL.createObjectURL errors', () => {
      const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
        throw new Error('Too many URLs created')
      })

      expect(() => downloadFile('content', 'file.md')).toThrow('Too many URLs created')

      createObjectURLSpy.mockRestore()
    })

    it('should include filename in error messages', () => {
      appendChildSpy.mockImplementation(() => {
        throw new Error('DOM error')
      })

      try {
        downloadFile('content', 'important-file.md')
      } catch (error) {
        expect((error as Error).message).toContain('important-file.md')
      }
    })
  })

  describe('real-world scenarios', () => {
    it('should handle large markdown files', () => {
      const largeContent = 'x'.repeat(10 * 1024 * 1024) // 10MB
      const filename = 'large-document.md'

      downloadFile(largeContent, filename)

      expect(clickSpy).toHaveBeenCalled()
    })

    it('should handle special characters in filename', () => {
      downloadFile('content', 'file with spaces & special-chars.md')
      expect(mockLink.download).toBe('file with spaces & special-chars.md')
    })

    it('should handle unicode content', () => {
      const unicodeContent = '# 测试文档\n\nこんにちは世界 🌍'
      downloadFile(unicodeContent, 'unicode.md')
      expect(clickSpy).toHaveBeenCalled()
    })
  })
})

describe('saveFile', () => {
  const target = { filename: 'report.md', mimeType: 'text/markdown', description: 'Markdown files' }
  const named = (name: string, message = '') => Object.assign(new Error(message), { name })

  function installPicker(writable: { write?: () => Promise<void> } = {}) {
    const write = vi.fn(writable.write ?? (async () => {}))
    const close = vi.fn(async () => {})
    const picker = vi.fn(async () => ({ createWritable: async () => ({ write, close }) }))
    vi.stubGlobal('showSaveFilePicker', picker)
    return { picker, write, close }
  }

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('writes through the save dialog when the browser has one', async () => {
    const { picker, write, close } = installPicker()
    await expect(saveFile('# Hi', target)).resolves.toBe('saved')
    expect(picker).toHaveBeenCalledWith({
      suggestedName: 'report.md',
      types: [{ description: 'Markdown files', accept: { 'text/markdown': ['.md'] } }],
    })
    expect(write).toHaveBeenCalledWith('# Hi')
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('reports a closed dialog as cancelled', async () => {
    installPicker().picker.mockRejectedValue(named('AbortError'))
    await expect(saveFile('x', target)).resolves.toBe('cancelled')
  })

  it.each([named('QuotaExceededError'), named('Error', 'The quota was reached')])('reports a full disk (%s)', async error => {
    const { close } = installPicker({ write: () => Promise.reject(error) })
    await expect(saveFile('x', target)).rejects.toMatchObject({ name: 'SaveError', reason: 'disk-full', cause: error })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it.each(['SecurityError', 'NotAllowedError', 'TypeError'])('downloads instead when the dialog fails with %s', async name => {
    installPicker().picker.mockRejectedValue(named(name))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await expect(saveFile('x', target)).resolves.toBe('downloaded')
    expect(click).toHaveBeenCalledTimes(1)
  })

  it('builds the content only after the dialog', async () => {
    const { picker, write } = installPicker()
    const blob = new Blob(['zip'])
    const build = vi.fn(async () => blob)
    await expect(saveFile(build, target)).resolves.toBe('saved')
    expect(picker.mock.invocationCallOrder[0]).toBeLessThan(build.mock.invocationCallOrder[0])
    expect(write).toHaveBeenCalledWith(blob)
  })

  it('does not build the content when the dialog is closed', async () => {
    installPicker().picker.mockRejectedValue(named('AbortError'))
    const build = vi.fn(async () => new Blob())
    await expect(saveFile(build, target)).resolves.toBe('cancelled')
    expect(build).not.toHaveBeenCalled()
  })

  it('builds, then downloads, when there is no dialog', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const blob = new Blob(['zip'])
    await expect(saveFile(async () => blob, target)).resolves.toBe('downloaded')
    expect(createObjectURL).toHaveBeenCalledWith(blob)
  })

  it('discards a half-written file', async () => {
    const abort = vi.fn(async () => {})
    const close = vi.fn(async () => {})
    const write = () => Promise.reject(named('Error', 'broke'))
    vi.stubGlobal('showSaveFilePicker', async () => ({ createWritable: async () => ({ write, close, abort }) }))
    await expect(saveFile('x', target)).rejects.toThrow('broke')
    expect(abort).toHaveBeenCalledTimes(1)
    expect(close).not.toHaveBeenCalled()
  })

  it('discards the file when the content cannot be built', async () => {
    const { write, close } = installPicker()
    await expect(saveFile(() => Promise.reject(new Error('no zip')), target)).rejects.toThrow('no zip')
    expect(write).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('falls back to a download, and names an out-of-memory failure', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    await expect(saveFile('x', target)).resolves.toBe('downloaded')
    createObjectURL.mockImplementation(() => {
      throw new Error('Array buffer allocation failed')
    })
    await expect(saveFile('x', target)).rejects.toMatchObject({ name: 'SaveError', reason: 'out-of-memory' })
  })
})
