import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MergeMarkdownPage from './page'
import { MERGE_LIMITS } from '@/features/merge-markdown/limits'
import { handOffFiles, takeFiles } from '@/lib/handoff'

// Mock LogContext
const mockAddLog = vi.fn()
vi.mock('@/features/diagnostics/LogContext', () => ({
  useLogs: () => ({
    addLog: mockAddLog,
  }),
}))

// Mock react-markdown and related plugins
vi.mock('react-markdown', () => ({
  default: ({ children }: { children: string }) => <div data-testid="markdown-preview">{children}</div>,
}))

vi.mock('remark-gfm', () => ({ default: vi.fn() }))
vi.mock('remark-math', () => ({ default: vi.fn() }))
vi.mock('rehype-katex', () => ({ default: vi.fn() }))

// Helper to create mock File with markdown content
function createMockMarkdownFile(name: string, content: string, size?: number): File {
  const blob = new Blob([content], { type: 'text/markdown' })
  const actualSize = size ?? blob.size
  const file = new File([blob], name, { type: 'text/markdown' })

  Object.defineProperty(file, 'size', {
    value: actualSize,
    writable: false,
  })

  // Mock FileReader for content reading
  const originalFileReader = global.FileReader
  global.FileReader = class MockFileReader {
    onload: ((e: { target: MockFileReader }) => void) | null = null
    onerror: (() => void) | null = null
    result: string | ArrayBuffer | null = null

    readAsText() {
      setTimeout(() => {
        this.result = content
        if (this.onload) {
          this.onload({ target: this })
        }
      }, 0)
    }
  } as any

  return file
}

/** Render the page and give it files, for the parts that only exist once there are some */
async function renderWithFiles(...names: string[]) {
  const view = render(<MergeMarkdownPage />)
  const input = view.container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
  fireEvent.change(input, { target: { files: names.map((name) => createMockMarkdownFile(name, `# ${name}`, 100)) } })
  await screen.findByRole('button', { name: `Remove ${names[names.length - 1]}` })
  return view
}

/** The message area is always there, so wait until it says something */
const filledAlert = (options?: { timeout: number }) =>
  waitFor(() => {
    const alert = screen.getByRole('alert')
    expect(alert).not.toBeEmptyDOMElement()
    return alert
  }, options)

/** Covers the page while files are over the drop zone */
const dropIndicator = () => screen.queryByRole('status', { name: 'Drop zone active' })

/** The page heading is inside the drop zone, so drag events fired on it reach it */
const canvas = () => screen.getByRole('heading', { level: 1, name: 'Merge Markdown' })

describe('MergeMarkdownPage', () => {
  beforeEach(() => {
    mockAddLog.mockClear()
    // Mock URL.createObjectURL and URL.revokeObjectURL
    global.URL.createObjectURL = vi.fn(() => 'blob:mock-url')
    global.URL.revokeObjectURL = vi.fn()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('rendering', () => {
    it('should render page title and description', () => {
      render(<MergeMarkdownPage />)
      expect(screen.getByRole('heading', { level: 1, name: 'Merge Markdown' })).toBeInTheDocument()
      expect(screen.getByText('Many files into one. They never leave your browser.')).toBeInTheDocument()
    })

    it('should render upload buttons', async () => {
      render(<MergeMarkdownPage />)
      expect(screen.getByRole('button', { name: 'Select Markdown files' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Select a folder' })).toBeInTheDocument()
    })

    it('should render add buttons once there are files', async () => {
      await renderWithFiles('a.md')
      expect(screen.getByRole('button', { name: 'Add files' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Add a folder' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Select Markdown files' })).not.toBeInTheDocument()
    })

    it('should render sort button, disabled until there are two files', async () => {
      await renderWithFiles('a.md')
      expect(screen.getByRole('button', { name: 'Sort A to Z' })).toBeDisabled()
    })

    it('should render merge options', async () => {
      await renderWithFiles('a.md')
      expect(screen.getByRole('checkbox', { name: 'File names as headings' })).toBeInTheDocument()
      expect(screen.getByRole('group', { name: 'Between files' })).toBeInTheDocument()
    })

    it('should render merge and clear buttons', async () => {
      await renderWithFiles('a.md')
      expect(screen.getByRole('button', { name: 'Merge Markdown' })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Clear all' })).toBeEnabled()
    })

    it('should show empty state when no files uploaded', () => {
      render(<MergeMarkdownPage />)
      expect(screen.getByRole('button', { name: 'Select Markdown files' })).toBeInTheDocument()
      expect(screen.getByText(/drop files and folders here/)).toBeInTheDocument()
      expect(screen.getByTestId('file-input')).toHaveAttribute('accept', '.md,.markdown')
      expect(screen.getByTestId('folder-input')).toHaveAttribute('webkitdirectory')
      expect(screen.queryByRole('list')).not.toBeInTheDocument()
    })

    it('should display file count', async () => {
      render(<MergeMarkdownPage />)
      expect(screen.getByText(new RegExp(`Up to ${MERGE_LIMITS.MAX_FILES} files`))).toBeInTheDocument()

      fireEvent.change(screen.getByTestId('file-input'), {
        target: { files: [createMockMarkdownFile('a.md', '# A', 100)] },
      })

      expect(await screen.findByText(`1 of ${MERGE_LIMITS.MAX_FILES} files, 100 Bytes`)).toBeInTheDocument()
    })

    it('should list the files as items of an ordered list', async () => {
      await renderWithFiles('a.md', 'b.md')
      const list = screen.getByRole('list')
      expect(list.tagName).toBe('OL')
      expect(list.children).toHaveLength(2)
    })

    it('should not offer merging when there are no files', () => {
      render(<MergeMarkdownPage />)
      expect(screen.queryByRole('button', { name: 'Merge Markdown' })).not.toBeInTheDocument()
    })

    it('should not offer clearing when there are no files', () => {
      render(<MergeMarkdownPage />)
      expect(screen.queryByRole('button', { name: 'Clear all' })).not.toBeInTheDocument()
    })
  })

  describe('handed-off files', () => {
    it('should load the files handed to the merge tool on mount, once', async () => {
      handOffFiles('merge', [
        createMockMarkdownFile('handed1.md', '# 1', 100),
        createMockMarkdownFile('handed2.md', '# 2', 100),
      ])

      const first = render(<MergeMarkdownPage />)

      expect(await screen.findByText('handed1.md')).toBeInTheDocument()
      expect(screen.getByText('handed2.md')).toBeInTheDocument()

      first.unmount()
      render(<MergeMarkdownPage />)
      expect(screen.getByRole('button', { name: 'Select Markdown files' })).toBeInTheDocument()
      expect(takeFiles('merge')).toEqual([])
    })

    it('should leave files handed to the PDF tool alone', () => {
      const pdf = new File(['x'], 'a.pdf', { type: 'application/pdf' })
      handOffFiles('pdf', [pdf])

      render(<MergeMarkdownPage />)

      expect(screen.getByRole('button', { name: 'Select Markdown files' })).toBeInTheDocument()
      expect(takeFiles('pdf')).toEqual([pdf])
    })
  })

  describe('file upload via button', () => {
    it('should upload valid markdown files', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file = createMockMarkdownFile('test.md', '# Hello World', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith('info', '1 file(s) selected for upload')
      })

      await waitFor(() => {
        expect(screen.getByText('test.md')).toBeInTheDocument()
      })
    })

    it('should log when upload button is clicked', async () => {
      await renderWithFiles('a.md')
      fireEvent.click(screen.getByRole('button', { name: 'Add files' }))

      expect(mockAddLog).toHaveBeenCalledWith('info', 'Add files button clicked')
    })

    it('should log when file selection is cancelled', async () => {
      const { container } = render(<MergeMarkdownPage />)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: null } })

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith('info', 'File selection cancelled')
      })
    })

    it('should upload multiple files', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file1 = createMockMarkdownFile('file1.md', '# File 1', 1000)
      const file2 = createMockMarkdownFile('file2.md', '# File 2', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file1, file2] } })

      await waitFor(() => {
        expect(screen.getByText('file1.md')).toBeInTheDocument()
        expect(screen.getByText('file2.md')).toBeInTheDocument()
      })
    })

    it('should accept .markdown extension', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file = createMockMarkdownFile('test.markdown', '# Test', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        expect(screen.getByText('test.markdown')).toBeInTheDocument()
      })
    })
  })

  describe('folder upload via button', () => {
    it('should upload folder with markdown files', async () => {
      const { container } = render(<MergeMarkdownPage />)

      // Create files with webkitRelativePath
      const file1 = createMockMarkdownFile('test1.md', '# Test 1', 1000)
      const file2 = createMockMarkdownFile('test2.md', '# Test 2', 1000)

      Object.defineProperty(file1, 'webkitRelativePath', { value: 'folder/test1.md' })
      Object.defineProperty(file2, 'webkitRelativePath', { value: 'folder/test2.md' })

      const folderButton = screen.getByRole('button', { name: 'Select a folder' })
      fireEvent.click(folderButton)

      const folderInput = container.querySelectorAll('input[type="file"]')[1] as HTMLInputElement
      fireEvent.change(folderInput, { target: { files: [file1, file2] } })

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith('info', 'Found 2 markdown file(s) in folder')
      })

      await waitFor(() => {
        expect(screen.getByText('test1.md')).toBeInTheDocument()
        expect(screen.getByText('test2.md')).toBeInTheDocument()
      })
    })

    it('should log when folder upload button is clicked', async () => {
      await renderWithFiles('a.md')
      fireEvent.click(screen.getByRole('button', { name: 'Add a folder' }))

      expect(mockAddLog).toHaveBeenCalledWith('info', 'Add a folder button clicked')
    })

    it('should filter out files in subdirectories', async () => {
      const { container } = render(<MergeMarkdownPage />)

      const file1 = createMockMarkdownFile('test1.md', '# Test 1', 1000)
      const file2 = createMockMarkdownFile('test2.md', '# Test 2', 1000)

      Object.defineProperty(file1, 'webkitRelativePath', { value: 'folder/test1.md' })
      Object.defineProperty(file2, 'webkitRelativePath', { value: 'folder/subfolder/test2.md' })

      const folderButton = screen.getByRole('button', { name: 'Select a folder' })
      fireEvent.click(folderButton)

      const folderInput = container.querySelectorAll('input[type="file"]')[1] as HTMLInputElement
      fireEvent.change(folderInput, { target: { files: [file1, file2] } })

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith('info', 'Found 1 markdown file(s) in folder')
      })

      await waitFor(() => {
        expect(screen.getByText('test1.md')).toBeInTheDocument()
      })
    })

    it('should show error when no markdown files in folder', async () => {
      const { container } = render(<MergeMarkdownPage />)

      const file = createMockMarkdownFile('test.txt', 'Not markdown', 1000)
      Object.defineProperty(file, 'webkitRelativePath', { value: 'folder/test.txt' })
      Object.defineProperty(file, 'name', { value: 'test.txt' })

      const folderButton = screen.getByRole('button', { name: 'Select a folder' })
      fireEvent.click(folderButton)

      const folderInput = container.querySelectorAll('input[type="file"]')[1] as HTMLInputElement
      fireEvent.change(folderInput, { target: { files: [file] } })

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith('error', 'No markdown files found in the immediate folder')
      })
    })

    it('should show a visible error for rejected files and let the user dismiss it', async () => {
      const { container } = render(<MergeMarkdownPage />)

      const good = createMockMarkdownFile('good.md', '# Good', 100)
      const bad = createMockMarkdownFile('notes.txt', 'Not markdown', 100)
      Object.defineProperty(bad, 'name', { value: 'notes.txt' })

      const fileInput = container.querySelectorAll('input[type="file"]')[0] as HTMLInputElement
      fireEvent.change(fileInput, { target: { files: [good, bad] } })

      const alert = await filledAlert()
      expect(alert).toHaveTextContent('notes.txt: Not a markdown file')
      expect(screen.getByText('good.md')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
      expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    })

    it('should not render links in previews as clickable anchors', async () => {
      const { container } = render(<MergeMarkdownPage />)

      const file = createMockMarkdownFile('links.md', 'See [site](https://example.com)', 100)
      const fileInput = container.querySelectorAll('input[type="file"]')[0] as HTMLInputElement
      fireEvent.change(fileInput, { target: { files: [file] } })

      await waitFor(() => {
        expect(screen.getByText('links.md')).toBeInTheDocument()
      })
      expect(container.querySelector('a[href="https://example.com"]')).toBeNull()
    })

    it('should log when folder selection is cancelled', async () => {
      const { container } = render(<MergeMarkdownPage />)

      const folderButton = screen.getByRole('button', { name: 'Select a folder' })
      fireEvent.click(folderButton)

      const folderInput = container.querySelectorAll('input[type="file"]')[1] as HTMLInputElement
      fireEvent.change(folderInput, { target: { files: null } })

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith('info', 'Folder selection cancelled')
      })
    })
  })

  describe('file validation', () => {
    it('should reject non-markdown files', async () => {
      const { container } = render(<MergeMarkdownPage />)

      // Create a file with .txt extension
      const file = new File(['content'], 'test.txt', { type: 'text/plain' })
      Object.defineProperty(file, 'size', { value: 1000 })

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith(
          'error',
          '1 file(s) failed validation',
          expect.objectContaining({
            errors: expect.arrayContaining([expect.stringContaining('Not a markdown file')])
          })
        )
      })
    })

    it('should reject files that exceed individual size limit', async () => {
      const { container } = render(<MergeMarkdownPage />)

      const largeFile = createMockMarkdownFile('large.md', '# Large', MERGE_LIMITS.MAX_FILE_SIZE + 1)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [largeFile] } })

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith(
          'error',
          '1 file(s) failed validation',
          expect.objectContaining({
            errors: expect.arrayContaining([expect.stringContaining('File too large')])
          })
        )
      })
    })

    it('should enforce maximum file count limit', async () => {
      const { container } = render(<MergeMarkdownPage />)

      // Create more files than the limit
      const files = Array.from({ length: MERGE_LIMITS.MAX_FILES + 5 }, (_, i) =>
        createMockMarkdownFile(`file${i}.md`, `# File ${i}`, 1000)
      )

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: files } })

      // Wait for success message for first 200 files
      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith(
          'success',
          `${MERGE_LIMITS.MAX_FILES} file(s) added successfully`,
          expect.any(Object)
        )
      })

      // Check that error about skipped files was logged
      await waitFor(() => {
        const errorCalls = mockAddLog.mock.calls.filter(call => call[0] === 'error')
        const hasSkippedError = errorCalls.some(call =>
          call[1] === '1 file(s) failed validation' &&
          call[2]?.errors?.some((err: string) => err.includes('5 file(s) skipped'))
        )
        expect(hasSkippedError).toBe(true)
      })
    })

    it('should enforce total size limit across all files', async () => {
      const { container } = render(<MergeMarkdownPage />)

      // Files just under half the total limit are valid on their own
      const file1Size = Math.floor(MERGE_LIMITS.MAX_TOTAL_SIZE / 2) - 1

      // Upload first batch of files
      const file1 = createMockMarkdownFile('file1.md', '# File 1', file1Size)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      let input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file1] } })

      // First file should succeed
      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith(
          'success',
          '1 file(s) added successfully',
          expect.any(Object)
        )
      })

      mockAddLog.mockClear()

      // Two more files of the same size push the total over the limit
      const moreFiles = Array.from({ length: 2 }, (_, i) =>
        createMockMarkdownFile(`file${i + 2}.md`, `# File ${i + 2}`, file1Size)
      )

      fireEvent.click(screen.getByRole('button', { name: 'Add files' }))
      input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: moreFiles } })

      // Some files should succeed, but some should fail with total size limit error
      await waitFor(() => {
        const errorCalls = mockAddLog.mock.calls.filter(call => call[0] === 'error')
        const hasSizeError = errorCalls.some(call =>
          call[1].includes('failed validation') &&
          call[2]?.errors?.some((err: string) => err.includes('Would exceed total size limit'))
        )
        expect(hasSizeError).toBe(true)
      }, { timeout: 3000 })
    })

    it('should accept files with valid MIME types', async () => {
      const { container } = render(<MergeMarkdownPage />)

      const file1 = createMockMarkdownFile('test1.md', '# Test', 1000)
      Object.defineProperty(file1, 'type', { value: 'text/markdown' })

      const file2 = createMockMarkdownFile('test2.md', '# Test', 1000)
      Object.defineProperty(file2, 'type', { value: 'text/plain' })

      const file3 = createMockMarkdownFile('test3.md', '# Test', 1000)
      Object.defineProperty(file3, 'type', { value: '' })

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file1, file2, file3] } })

      await waitFor(() => {
        expect(screen.getByText('test1.md')).toBeInTheDocument()
        expect(screen.getByText('test2.md')).toBeInTheDocument()
        expect(screen.getByText('test3.md')).toBeInTheDocument()
      })
    })

    it('should reject binary files', async () => {
      const { container } = render(<MergeMarkdownPage />)

      const file = createMockMarkdownFile('test.md', 'PK\0', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith(
          'error',
          '1 file(s) failed validation',
          expect.objectContaining({
            errors: expect.arrayContaining([expect.stringContaining('Not a text file')])
          })
        )
      })
    })
  })

  describe('drag and drop files', () => {
    it('should show drag overlay on drag enter', () => {
      render(<MergeMarkdownPage />)
      expect(dropIndicator()).toBeNull()

      fireEvent.dragEnter(canvas(), {
        dataTransfer: { types: ['Files'] }
      })

      expect(dropIndicator()).not.toBeNull()
      expect(mockAddLog).toHaveBeenCalledWith('info', 'Files dragged over canvas')
    })

    it('should hide drag overlay on drag leave', () => {
      render(<MergeMarkdownPage />)

      fireEvent.dragEnter(canvas(), {
        dataTransfer: { types: ['Files'] }
      })

      expect(dropIndicator()).not.toBeNull()

      fireEvent.dragLeave(canvas(), {
        dataTransfer: { types: ['Files'] },
        relatedTarget: null
      })

      expect(dropIndicator()).toBeNull()
    })

    it('should upload files on drop', async () => {
      render(<MergeMarkdownPage />)

      const file = createMockMarkdownFile('dropped.md', '# Dropped File', 1000)

      fireEvent.drop(canvas(), {
        dataTransfer: { types: ['Files'], items: [], files: [file] }
      })

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith('info', '1 file(s) dropped on canvas')
      })

      await waitFor(() => {
        expect(screen.getByText('dropped.md')).toBeInTheDocument()
      })
    })

    it('should not show drag overlay when reordering files', () => {
      render(<MergeMarkdownPage />)

      fireEvent.dragEnter(canvas(), {
        dataTransfer: { types: ['application/x-file-reorder'] }
      })

      expect(dropIndicator()).toBeNull()
      expect(mockAddLog).not.toHaveBeenCalledWith('info', 'Files dragged over canvas')
    })
  })

  describe('file removal', () => {
    it('should remove individual file', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file = createMockMarkdownFile('test.md', '# Test', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        expect(screen.getByText('test.md')).toBeInTheDocument()
      })

      const removeButton = screen.getByLabelText('Remove test.md')
      fireEvent.click(removeButton)

      await waitFor(() => {
        expect(screen.queryByText('test.md')).not.toBeInTheDocument()
      })

      expect(mockAddLog).toHaveBeenCalledWith('info', 'Removed file: test.md')
    })

    it('should remove correct file when multiple files exist', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file1 = createMockMarkdownFile('file1.md', '# File 1', 1000)
      const file2 = createMockMarkdownFile('file2.md', '# File 2', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file1, file2] } })

      await waitFor(() => {
        expect(screen.getByText('file1.md')).toBeInTheDocument()
        expect(screen.getByText('file2.md')).toBeInTheDocument()
      })

      const removeButton = screen.getByLabelText('Remove file1.md')
      fireEvent.click(removeButton)

      await waitFor(() => {
        expect(screen.queryByText('file1.md')).not.toBeInTheDocument()
        expect(screen.getByText('file2.md')).toBeInTheDocument()
      })
    })
  })

  describe('clear all files', () => {
    it('should clear all files', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file1 = createMockMarkdownFile('file1.md', '# File 1', 1000)
      const file2 = createMockMarkdownFile('file2.md', '# File 2', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file1, file2] } })

      await waitFor(() => {
        expect(screen.getByText('file1.md')).toBeInTheDocument()
        expect(screen.getByText('file2.md')).toBeInTheDocument()
      })

      const clearButton = screen.getByRole('button', { name: 'Clear all' })
      fireEvent.click(clearButton)

      await waitFor(() => {
        expect(screen.queryByText('file1.md')).not.toBeInTheDocument()
        expect(screen.queryByText('file2.md')).not.toBeInTheDocument()
      })

      expect(mockAddLog).toHaveBeenCalledWith('info', 'Cleared all 2 file(s)')
    })

    it('should reset sort mode when clearing all files', async () => {
      await renderWithFiles('a.md', 'b.md')

      // none → alphabetical → reverseAlphabetical → alphabetical
      fireEvent.click(screen.getByRole('button', { name: 'Sort A to Z' }))
      expect(screen.getByRole('button', { name: 'Sort Z to A' })).toBeInTheDocument()

      // Clear all
      fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))

      // Files added afterwards are not sorted, and the button offers A to Z again
      fireEvent.change(screen.getByTestId('file-input'), {
        target: { files: [createMockMarkdownFile('z.md', '# Z', 100), createMockMarkdownFile('a.md', '# A', 100)] },
      })
      await screen.findByText('z.md')
      expect(screen.getAllByRole('button', { name: /^Preview / }).map((b) => b.getAttribute('aria-label'))).toEqual([
        'Preview z.md',
        'Preview a.md',
      ])
      expect(screen.getByRole('button', { name: 'Sort A to Z' })).toBeInTheDocument()
    })
  })

  describe('undo and saved message', () => {
    const names = () =>
      screen.getAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label')!.slice('Remove '.length))

    it('should put a removed file back where it was', async () => {
      await renderWithFiles('a.md', 'b.md', 'c.md')

      fireEvent.click(screen.getByRole('button', { name: 'Remove b.md' }))
      expect(names()).toEqual(['a.md', 'c.md'])
      expect(screen.getByText('Removed 1 file.')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
      await waitFor(() => expect(names()).toEqual(['a.md', 'b.md', 'c.md']))
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    })

    it('should bring everything back after Clear all', async () => {
      await renderWithFiles('a.md', 'b.md')

      fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
      expect(screen.getByRole('button', { name: 'Select Markdown files' })).toBeInTheDocument()
      expect(screen.getByText('Removed 2 files.')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
      await waitFor(() => expect(names()).toEqual(['a.md', 'b.md']))
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    })

    it('should close the offer to undo', async () => {
      await renderWithFiles('a.md', 'b.md')
      fireEvent.click(screen.getByRole('button', { name: 'Remove a.md' }))

      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
      expect(names()).toEqual(['b.md'])
    })

    it('should say what was saved', async () => {
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
      await renderWithFiles('a.md')
      expect(screen.queryByText(/merged\.md/)).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Merge Markdown' }))

      expect(await screen.findByText('Download started: merged.md')).toHaveAttribute('role', 'status')
    })
  })

  describe('sorting functionality', () => {
    const previewNames = () =>
      screen.getAllByRole('button', { name: /^Preview / }).map((b) => b.getAttribute('aria-label')!.slice('Preview '.length))

    it('should sort files alphabetically A → Z', async () => {
      await renderWithFiles('c.md', 'a.md', 'b.md')

      fireEvent.click(screen.getByRole('button', { name: 'Sort A to Z' })) // none → alphabetical

      expect(mockAddLog).toHaveBeenCalledWith('info', 'Sort mode changed to: alphabetical')
      expect(previewNames()).toEqual(['a.md', 'b.md', 'c.md'])
      expect(screen.getByRole('button', { name: 'Sort Z to A' })).toBeInTheDocument()
    })

    it('should sort files alphabetically Z → A', async () => {
      await renderWithFiles('a.md', 'c.md')

      fireEvent.click(screen.getByRole('button', { name: 'Sort A to Z' })) // none → alphabetical
      fireEvent.click(screen.getByRole('button', { name: 'Sort Z to A' })) // alphabetical → reverseAlphabetical

      expect(mockAddLog).toHaveBeenCalledWith('info', 'Sort mode changed to: reverseAlphabetical')
      expect(previewNames()).toEqual(['c.md', 'a.md'])
      expect(screen.getByRole('button', { name: 'Sort A to Z' })).toBeInTheDocument()
    })

    it('should toggle back to alphabetical from reverse', async () => {
      await renderWithFiles('a.md', 'b.md')

      // Click through all sort states
      fireEvent.click(screen.getByRole('button', { name: 'Sort A to Z' })) // none → alphabetical
      fireEvent.click(screen.getByRole('button', { name: 'Sort Z to A' })) // alphabetical → reverseAlphabetical
      mockAddLog.mockClear()
      fireEvent.click(screen.getByRole('button', { name: 'Sort A to Z' })) // reverseAlphabetical → alphabetical

      expect(previewNames()).toEqual(['a.md', 'b.md'])
      expect(screen.getByRole('button', { name: 'Sort Z to A' })).toBeInTheDocument()
      expect(mockAddLog).toHaveBeenCalledWith('info', 'Sort mode changed to: alphabetical')
    })
  })

  describe('merge options', () => {
    it('should toggle file headers option', async () => {
      await renderWithFiles('a.md')
      const checkbox = screen.getByRole('checkbox', { name: /File names as headings/ })

      expect(checkbox).toBeChecked() // Default is enabled

      fireEvent.click(checkbox)
      expect(mockAddLog).toHaveBeenCalledWith('info', 'File headers disabled')
      expect(checkbox).not.toBeChecked()

      fireEvent.click(checkbox)
      expect(mockAddLog).toHaveBeenCalledWith('info', 'File headers enabled')
      expect(checkbox).toBeChecked()
    })


  })

  describe('merge and download', () => {
    it('should merge files and trigger download', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file1 = createMockMarkdownFile('file1.md', '# File 1\n\nContent 1', 1000)
      const file2 = createMockMarkdownFile('file2.md', '# File 2\n\nContent 2', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file1, file2] } })

      await waitFor(() => {
        expect(screen.getByText('file1.md')).toBeInTheDocument()
      })

      // Mock document methods for download
      const createElementSpy = vi.spyOn(document, 'createElement')
      const appendChildSpy = vi.spyOn(document.body, 'appendChild')

      const mergeButton = screen.getByRole('button', { name: 'Merge Markdown' })
      fireEvent.click(mergeButton)

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith('info', 'Merging 2 file(s)', expect.any(Object))
        expect(mockAddLog).toHaveBeenCalledWith('success', 'Files merged successfully', expect.any(Object))
        expect(mockAddLog).toHaveBeenCalledWith('success', 'Merged file downloaded', { filename: 'merged.md' })
      })

      expect(createElementSpy).toHaveBeenCalledWith('a')
      expect(appendChildSpy).toHaveBeenCalled()
      expect(document.querySelector('a[download]')).toBeNull()
    })

    it('should merge with headers when enabled', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file = createMockMarkdownFile('test.md', 'Content', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        expect(screen.getByText('test.md')).toBeInTheDocument()
      })

      const mergeButton = screen.getByRole('button', { name: 'Merge Markdown' })
      fireEvent.click(mergeButton)

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith(
          'info',
          'Merging 1 file(s)',
          expect.objectContaining({ headers: true })
        )
      })
    })

    it('should merge without headers when disabled', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file = createMockMarkdownFile('test.md', 'Content', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        expect(screen.getByText('test.md')).toBeInTheDocument()
      })

      // Disable headers
      const checkbox = screen.getByRole('checkbox', { name: /File names as headings/ })
      fireEvent.click(checkbox)

      const mergeButton = screen.getByRole('button', { name: 'Merge Markdown' })
      fireEvent.click(mergeButton)

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith(
          'info',
          'Merging 1 file(s)',
          expect.objectContaining({ headers: false })
        )
      })
    })

    it('should merge with page breaks separator', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file = createMockMarkdownFile('test.md', 'Content', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        expect(screen.getByText('test.md')).toBeInTheDocument()
      })

      // Change to page break
      const pageBreakRadio = screen.getByRole('radio', { name: /^A line across the page/ })
      fireEvent.click(pageBreakRadio)

      const mergeButton = screen.getByRole('button', { name: 'Merge Markdown' })
      fireEvent.click(mergeButton)

      await waitFor(() => {
        expect(mockAddLog).toHaveBeenCalledWith(
          'info',
          'Merging 1 file(s)',
          expect.objectContaining({ separator: 'page-break' })
        )
      })
    })

    it('should not be able to merge again once all files are removed', async () => {
      await renderWithFiles('a.md')

      fireEvent.click(screen.getByRole('button', { name: 'Remove a.md' }))

      expect(screen.queryByRole('button', { name: 'Merge Markdown' })).not.toBeInTheDocument()
    })
  })

  describe('empty state button', () => {
    const inputClick = () => vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})

    it('should open file browser when it is clicked', () => {
      const click = inputClick()
      render(<MergeMarkdownPage />)

      fireEvent.click(screen.getByRole('button', { name: 'Select Markdown files' }))

      expect(click).toHaveBeenCalledTimes(1)
      expect(click.mock.contexts[0]).toBe(screen.getByTestId('file-input'))
      click.mockRestore()
    })

    it('should support keyboard navigation', async () => {
      const user = userEvent.setup()
      const click = inputClick()
      render(<MergeMarkdownPage />)
      screen.getByRole('button', { name: 'Select Markdown files' }).focus()

      await user.keyboard('{Enter}')
      expect(click).toHaveBeenCalledTimes(1)

      await user.keyboard(' ')
      expect(click).toHaveBeenCalledTimes(2)
      click.mockRestore()
    })

    it('should not trigger on other keyboard keys', async () => {
      const user = userEvent.setup()
      const click = inputClick()
      render(<MergeMarkdownPage />)
      screen.getByRole('button', { name: 'Select Markdown files' }).focus()

      await user.keyboard('a')

      expect(click).not.toHaveBeenCalled()
      click.mockRestore()
    })
  })

  describe('preview dialog', () => {
    it('should show one file at reading size and close again', async () => {
      await renderWithFiles('a.md', 'b.md')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Preview b.md' }))

      const dialog = screen.getByRole('dialog', { name: 'Preview of b.md' })
      expect(dialog).toHaveAttribute('open')
      expect(within(dialog).getByRole('region', { name: 'File content' })).toHaveTextContent('# b.md')

      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('should close on a press on the backdrop, but not inside', async () => {
      await renderWithFiles('a.md')
      fireEvent.click(screen.getByRole('button', { name: 'Preview a.md' }))
      const dialog = screen.getByRole('dialog')

      fireEvent.click(within(dialog).getByRole('region', { name: 'File content' }))
      expect(screen.getByRole('dialog')).toBeInTheDocument()

      fireEvent.click(dialog)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  describe('markdown preview', () => {
    it('should render markdown preview for uploaded files', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file = createMockMarkdownFile('test.md', '# Hello World\n\nThis is a test.', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        const preview = screen.getByTestId('markdown-preview')
        expect(preview).toBeInTheDocument()
        expect(preview).toHaveTextContent('# Hello World')
      })
    })

    it('should display file size in card', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file = createMockMarkdownFile('test.md', '# Test', 1234)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        expect(screen.getByText('test.md')).toBeInTheDocument()
        expect(screen.getByText('1.21 KB')).toBeInTheDocument()
      })
    })
  })

  describe('file reordering', () => {
    it('should allow dragging files to reorder', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file1 = createMockMarkdownFile('file1.md', '# File 1', 1000)
      const file2 = createMockMarkdownFile('file2.md', '# File 2', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file1, file2] } })

      await waitFor(() => {
        expect(screen.getByText('file1.md')).toBeInTheDocument()
        expect(screen.getByText('file2.md')).toBeInTheDocument()
      })

      const cards = container.querySelectorAll('[draggable="true"]')
      expect(cards.length).toBe(2)

      const firstCard = cards[0] as HTMLElement
      const secondCard = cards[1] as HTMLElement

      fireEvent.dragStart(firstCard, {
        dataTransfer: {
          effectAllowed: 'move',
          setData: vi.fn(),
          setDragImage: vi.fn(),
        }
      })

      fireEvent.dragOver(secondCard, { dataTransfer: { types: ['application/x-file-reorder'] } })
      fireEvent.drop(secondCard, { dataTransfer: { types: ['application/x-file-reorder'] } })

      expect(mockAddLog).toHaveBeenCalledWith('info', 'Reordered files', { from: 'file1.md', fromPosition: 1, toPosition: 2 })
    })
  })

  describe('accessibility', () => {
    it('should have proper ARIA labels for remove buttons', async () => {
      const { container } = render(<MergeMarkdownPage />)
      const file = createMockMarkdownFile('test.md', '# Test', 1000)

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        const removeButton = screen.getByLabelText('Remove test.md')
        expect(removeButton).toBeInTheDocument()
      })
    })

    it('should name the sort button after what it does next', async () => {
      await renderWithFiles('a.md', 'b.md')
      expect(screen.getByRole('button', { name: 'Sort A to Z' })).toBeEnabled()
    })

    it('should announce moves in a live region', async () => {
      await renderWithFiles('a.md', 'b.md', 'c.md')
      // The last of the page's live regions; the other one tells what was saved
      const status = screen.getAllByRole('status').at(-1)!
      expect(status).toBeEmptyDOMElement()

      fireEvent.click(screen.getByRole('button', { name: 'Move a.md later (position 1 of 3)' }))
      expect(status).toHaveTextContent('a.md is now 2 of 3')

      fireEvent.click(screen.getByRole('button', { name: 'Move c.md earlier (position 3 of 3)' }))
      expect(status).toHaveTextContent('c.md is now 2 of 3')
    })

    it('should keep focus in the list when a file is removed', async () => {
      await renderWithFiles('a.md', 'b.md')

      fireEvent.click(screen.getByRole('button', { name: 'Remove a.md' }))

      expect(screen.getByRole('button', { name: 'Preview b.md' })).toHaveFocus()
    })

    it('should have accessible empty state', () => {
      render(<MergeMarkdownPage />)
      const choose = screen.getByRole('button', { name: 'Select Markdown files' })

      expect(choose).toHaveAccessibleDescription(/drop files and folders here/)
    })
  })

  describe('edge cases', () => {
    it('should handle FileReader error gracefully', async () => {
      // Save original FileReader
      const originalFileReader = global.FileReader

      // Create a FileReader that errors out
      let fileReaderInstance: any

      global.FileReader = class MockFileReader {
        onload: ((e: ProgressEvent<FileReader>) => void) | null = null
        onerror: (() => void) | null = null
        result: string | ArrayBuffer | null = null

        constructor() {
          fileReaderInstance = this
        }

        readAsText() {
          // Trigger error asynchronously
          setTimeout(() => {
            if (this.onerror) {
              this.onerror()
            }
          }, 0)
        }
      } as any

      const { container } = render(<MergeMarkdownPage />)

      // Create a real file (not using our mock helper)
      const file = new File(['# Test'], 'test.md', { type: 'text/markdown' })
      Object.defineProperty(file, 'size', { value: 1000 })

      const uploadButton = screen.getByRole('button', { name: 'Select Markdown files' })
      fireEvent.click(uploadButton)

      const input = container.querySelector('input[type="file"][accept=".md,.markdown"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [file] } })

      await waitFor(() => {
        const errorCalls = mockAddLog.mock.calls.filter(call => call[0] === 'error')
        const hasReadError = errorCalls.some(call =>
          call[1].includes('Failed to read file') || call[2]?.errors?.some((err: string) => err.includes('Failed to read file'))
        )
        expect(hasReadError).toBe(true)
      }, { timeout: 2000 })

      // Restore original FileReader
      global.FileReader = originalFileReader
    })
  })
})
