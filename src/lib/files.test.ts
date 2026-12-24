import { describe, it, expect } from 'vitest'
import {
  assignMarkdownNames,
  filterImmediateFolderFiles,
  filterConvertibleFiles,
  getFolderName,
  isSamePick,
  replaceExtension,
  safeFileName,
} from './files'

// Helper to create mock File with custom properties
function createMockFile(
  name: string,
  size: number,
  type: string = 'application/pdf',
  webkitRelativePath?: string
): File {
  const blob = new Blob(['test content'], { type })
  const file = new File([blob], name, { type })

  // Override size property
  Object.defineProperty(file, 'size', {
    value: size,
    writable: false,
  })

  // Add webkitRelativePath if provided
  if (webkitRelativePath) {
    Object.defineProperty(file, 'webkitRelativePath', {
      value: webkitRelativePath,
      writable: false,
    })
  }

  return file
}

describe('filterConvertibleFiles', () => {
  it('should filter files by PDF mime type', () => {
    const files = [
      createMockFile('doc.pdf', 1000, 'application/pdf'),
      createMockFile('image.gif', 500, 'image/gif'),
      createMockFile('text.txt', 200, 'text/plain'),
    ]

    const result = filterConvertibleFiles(files)

    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('doc.pdf')
  })

  it('goes by the extension, not the type', () => {
    const files = [createMockFile('a.pdf', 1, ''), createMockFile('scan', 1, 'application/pdf')]
    expect(filterConvertibleFiles(files).map(f => f.name)).toEqual(['a.pdf'])
  })

  it('should filter files by .pdf extension (case insensitive)', () => {
    const files = [
      createMockFile('doc.PDF', 1000, 'application/octet-stream'),
      createMockFile('another.Pdf', 500, 'application/octet-stream'),
      createMockFile('text.txt', 200, 'text/plain'),
    ]

    const result = filterConvertibleFiles(files)

    expect(result).toHaveLength(2)
    expect(result.map(f => f.name)).toEqual(['doc.PDF', 'another.Pdf'])
  })

  it('should handle empty array', () => {
    const result = filterConvertibleFiles([])
    expect(result).toEqual([])
  })

  it('should return empty array when no PDFs found', () => {
    const files = [
      createMockFile('image.gif', 500, 'image/gif'),
      createMockFile('text.txt', 200, 'text/plain'),
    ]

    const result = filterConvertibleFiles(files)
    expect(result).toEqual([])
  })
})

describe('filterImmediateFolderFiles', () => {
  it('should include files without webkitRelativePath', () => {
    const files = [
      createMockFile('doc1.pdf', 1000),
      createMockFile('doc2.pdf', 1000),
    ]

    const result = filterImmediateFolderFiles(files)

    expect(result).toHaveLength(2)
  })

  it('should include files in immediate folder (one slash)', () => {
    const files = [
      createMockFile('doc1.pdf', 1000, 'application/pdf', 'folder/doc1.pdf'),
      createMockFile('doc2.pdf', 1000, 'application/pdf', 'folder/doc2.pdf'),
    ]

    const result = filterImmediateFolderFiles(files)

    expect(result).toHaveLength(2)
  })

  it('should exclude files in nested folders (multiple slashes)', () => {
    const files = [
      createMockFile('doc1.pdf', 1000, 'application/pdf', 'folder/doc1.pdf'),
      createMockFile('doc2.pdf', 1000, 'application/pdf', 'folder/subfolder/doc2.pdf'),
      createMockFile('doc3.pdf', 1000, 'application/pdf', 'folder/sub1/sub2/doc3.pdf'),
    ]

    const result = filterImmediateFolderFiles(files)

    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('doc1.pdf')
  })

  it('should handle mixed files with and without paths', () => {
    const files = [
      createMockFile('doc1.pdf', 1000),
      createMockFile('doc2.pdf', 1000, 'application/pdf', 'folder/doc2.pdf'),
      createMockFile('doc3.pdf', 1000, 'application/pdf', 'folder/subfolder/doc3.pdf'),
    ]

    const result = filterImmediateFolderFiles(files)

    expect(result).toHaveLength(2)
    expect(result.map(f => f.name)).toEqual(['doc1.pdf', 'doc2.pdf'])
  })
})

describe('getFolderName', () => {
  it('should return null for files without webkitRelativePath', () => {
    const file = createMockFile('doc.pdf', 1000)
    const result = getFolderName(file)
    expect(result).toBeNull()
  })

  it('should extract folder name from path', () => {
    const file = createMockFile('doc.pdf', 1000, 'application/pdf', 'my-folder/doc.pdf')
    const result = getFolderName(file)
    expect(result).toBe('my-folder')
  })

  it('should extract folder name from nested path', () => {
    const file = createMockFile('doc.pdf', 1000, 'application/pdf', 'my-folder/subfolder/doc.pdf')
    const result = getFolderName(file)
    expect(result).toBe('my-folder')
  })

  it('should return null for path without slash', () => {
    const file = createMockFile('doc.pdf', 1000, 'application/pdf', 'doc.pdf')
    const result = getFolderName(file)
    expect(result).toBeNull()
  })
})

describe('assignMarkdownNames', () => {
  const pdf = (name: string) => createMockFile(name, 1)
  const names = (files: File[], existing?: Map<File, string>) => [...assignMarkdownNames(files, existing).values()]

  it.each([
    [['a.pdf', 'b.PDF'], ['a.md', 'b.md']],
    [['a.pdf', 'a.pdf', 'a.pdf'], ['a.md', 'a (1).md', 'a (2).md']],
    [['a (1).pdf', 'a.pdf', 'a.pdf'], ['a (1).md', 'a.md', 'a (2).md']],
    [['v1.2.pdf', 'scan'], ['v1.2.md', 'scan.md']],
  ])('names %j as %j', (input, expected) => {
    expect(names(input.map(pdf))).toEqual(expected)
  })

  it('keeps earlier names and does not change the given map', () => {
    const first = assignMarkdownNames([pdf('a.pdf')])
    expect(names([pdf('a.pdf')], first)).toEqual(['a.md', 'a (1).md'])
    expect(first.size).toBe(1)
  })
})

describe('assignMarkdownNames: names that work everywhere', () => {
  const names = (...input: string[]) => [...assignMarkdownNames(input.map(n => new File([], n))).values()]
  const bytes = (text: string) => new TextEncoder().encode(text).length

  it('keeps names apart that differ only in case or Unicode form', () => {
    expect(names('Report.pdf', 'report.pdf', 'caf\u00e9.pdf', 'cafe\u0301.pdf')).toEqual([
      'Report.md', 'report (1).md', 'caf\u00e9.md', 'cafe\u0301 (1).md',
    ])
  })

  it('compares against earlier names the same way', () => {
    const first = assignMarkdownNames([new File([], 'A.pdf')])
    expect([...assignMarkdownNames([new File([], 'a.pdf')], first).values()]).toEqual(['A.md', 'a (1).md'])
  })

  it.each([
    ['a<b>c:d"e|f?g*h\\i/j\u0001.pdf', 'a_b_c_d_e_f_g_h_i_j_.md'],
    ['notes . .pdf', 'notes.md'],
    ['.pdf', 'document.md'],
    ['...pdf', 'document.md'],
    ['CON.pdf', '_CON.md'],
    ['com1.v2.pdf', '_com1.v2.md'],
    ['console.pdf', 'console.md'],
  ])('names %j as %j', (input, expected) => {
    expect(names(input)).toEqual([expected])
  })

  it('shortens long names without splitting a character, number included', () => {
    const long = `${'\u{1F600}'.repeat(100)}.pdf`
    const [first, second] = names(long, long)
    for (const name of [first, second]) {
      expect(bytes(name)).toBeLessThanOrEqual(200)
      // A lone surrogate would not survive the round trip
      expect(new TextDecoder().decode(new TextEncoder().encode(name))).toBe(name)
    }
    expect(second).toMatch(/ \(1\)\.md$/)
    expect(second).not.toBe(first)
  })
})

describe('safeFileName', () => {
  it.each([
    ['my papers.zip', 'my papers.zip'],
    ['a: b?.zip', 'a_ b_.zip'],
    ['nul.zip', '_nul.zip'],
    ['report. ', 'report'],
    ['v1 . final', 'v1 . final'],
    ['', 'document'],
  ])('turns %j into %j', (input, expected) => {
    expect(safeFileName(input)).toBe(expected)
  })

  it('keeps the extension of a long name', () => {
    const name = safeFileName(`${'x'.repeat(300)}.zip`)
    expect(name).toBe(`${'x'.repeat(196)}.zip`)
  })
})

describe('isSamePick', () => {
  const file = (name: string, content = 'x', lastModified = 1, path?: string) => {
    const f = new File([content], name, { lastModified })
    if (path) Object.defineProperty(f, 'webkitRelativePath', { value: path })
    return f
  }

  it('matches name, size, date and folder path', () => {
    expect(isSamePick(file('a.pdf'), file('a.pdf'))).toBe(true)
    expect(isSamePick(file('a.pdf'), file('b.pdf'))).toBe(false)
    expect(isSamePick(file('a.pdf'), file('a.pdf', 'xx'))).toBe(false)
    expect(isSamePick(file('a.pdf'), file('a.pdf', 'x', 2))).toBe(false)
    expect(isSamePick(file('a.pdf'), file('a.pdf', 'x', 1, 'dir/a.pdf'))).toBe(false)
  })
})

describe('replaceExtension', () => {
  describe('normal files with extensions', () => {
    it('should replace simple extension', () => {
      expect(replaceExtension('document.pdf', 'md')).toBe('document.md')
      expect(replaceExtension('file.txt', 'pdf')).toBe('file.pdf')
      expect(replaceExtension('image.png', 'jpg')).toBe('image.jpg')
    })

    it('should replace multi-part extensions', () => {
      expect(replaceExtension('archive.tar.gz', 'zip')).toBe('archive.tar.zip')
      expect(replaceExtension('backup.tar.bz2', 'gz')).toBe('backup.tar.gz')
    })

    it('should handle files with multiple dots in name', () => {
      expect(replaceExtension('my.file.name.pdf', 'md')).toBe('my.file.name.md')
      expect(replaceExtension('test.v2.final.docx', 'pdf')).toBe('test.v2.final.pdf')
    })
  })

  describe('dotfiles (hidden files)', () => {
    it('should append extension to single dotfile', () => {
      expect(replaceExtension('.config', 'md')).toBe('.config.md')
      expect(replaceExtension('.gitignore', 'bak')).toBe('.gitignore.bak')
      expect(replaceExtension('.env', 'local')).toBe('.env.local')
    })

    it('should append extension to double-dot prefix', () => {
      expect(replaceExtension('..config', 'md')).toBe('..config.md')
      expect(replaceExtension('...hidden', 'md')).toBe('...hidden.md')
    })

    it('should replace extension in dotfile with extension', () => {
      expect(replaceExtension('.bashrc.backup', 'old')).toBe('.bashrc.old')
      expect(replaceExtension('.vimrc.swp', 'bak')).toBe('.vimrc.bak')
    })
  })

  describe('files without extensions', () => {
    it('should append extension to filename without extension', () => {
      expect(replaceExtension('README', 'md')).toBe('README.md')
      expect(replaceExtension('Makefile', 'bak')).toBe('Makefile.bak')
      expect(replaceExtension('LICENSE', 'txt')).toBe('LICENSE.txt')
    })
  })

  describe('edge cases', () => {
    it('should handle empty string', () => {
      expect(replaceExtension('', 'md')).toBe('.md')
    })

    it('should handle single dot', () => {
      expect(replaceExtension('.', 'md')).toBe('..md')
    })

    it('should handle multiple dots only', () => {
      expect(replaceExtension('..', 'md')).toBe('...md')
      expect(replaceExtension('...', 'md')).toBe('....md')
    })

    it('should handle filename ending with dot', () => {
      expect(replaceExtension('file.', 'md')).toBe('file.md')
    })

    it('should handle very long extensions', () => {
      expect(replaceExtension('file.verylongextension', 'md')).toBe('file.md')
    })
  })

  describe('real-world scenarios', () => {
    it('should convert PDF to markdown', () => {
      expect(replaceExtension('research-paper.pdf', 'md')).toBe('research-paper.md')
      expect(replaceExtension('2023-Q4-Report.pdf', 'md')).toBe('2023-Q4-Report.md')
    })

    it('should handle versioned files', () => {
      expect(replaceExtension('doc-v1.0.pdf', 'md')).toBe('doc-v1.0.md')
      expect(replaceExtension('app-2.1.5.tar.gz', 'zip')).toBe('app-2.1.5.tar.zip')
    })

    it('should handle dates in filenames', () => {
      expect(replaceExtension('report-2024-01-15.pdf', 'md')).toBe('report-2024-01-15.md')
    })
  })
})
