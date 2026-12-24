import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { takeFiles } from '@/lib/handoff'
import HomeDrop from './HomeDrop'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

const addLog = vi.fn()
vi.mock('@/features/diagnostics/LogContext', () => ({ useLogs: () => ({ addLog }) }))

const file = (name: string, type = '') => new File(['x'], name, { type })
const pdf = (name = 'a.pdf') => file(name, 'application/pdf')
const md = (name = 'a.md') => file(name, 'text/markdown')

/** Drop one folder with these files */
const dropFolder = (...files: File[]) => {
  const entries = files.map((content) => ({ name: content.name, isFile: true, isDirectory: false, file: (done: (file: File) => void) => done(content) }))
  const folder = {
    name: 'folder',
    isFile: false,
    isDirectory: true,
    createReader: () => ({ readEntries: (done: (batch: unknown[]) => void) => done(entries.splice(0)) }),
  }
  fireEvent.drop(document.body, { dataTransfer: { types: ['Files'], items: [{ webkitGetAsEntry: () => folder }], files: [] } })
}
/** Drop files on the document, away from the sheet itself */
const drop = (...files: File[]) => fireEvent.drop(document.body, { dataTransfer: { files } })

beforeEach(() => {
  push.mockClear()
  addLog.mockClear()
  takeFiles('pdf')
  takeFiles('merge')
})

describe('files dropped on the home page', () => {
  it('opens PDF to Markdown with the PDFs', () => {
    render(<HomeDrop />)
    // The second one is a PDF by its name alone
    const files = [pdf(), file('B.PDF')]

    drop(...files)

    expect(push).toHaveBeenCalledExactlyOnceWith('/pdf-to-markdown')
    expect(takeFiles('pdf')).toEqual(files)
    expect(takeFiles('merge')).toEqual([])
    expect(addLog).toHaveBeenCalledWith('info', 'Home page: opening PDF to Markdown with files', { fileCount: 2 })
  })

  it('opens Merge Markdown with the Markdown files', () => {
    render(<HomeDrop />)
    const files = [md(), file('b.MARKDOWN')]

    drop(...files)

    expect(push).toHaveBeenCalledExactlyOnceWith('/merge-markdown')
    expect(takeFiles('merge')).toEqual(files)
    expect(takeFiles('pdf')).toEqual([])
  })

  it.each([
    ['PDFs mixed with Markdown', [pdf(), md()], 'Add PDFs or Markdown files, not both at once. They go to different tools.'],
    ['other files', [file('a.txt', 'text/plain'), file('b.gif', 'image/gif')], 'Those are not PDFs, pictures or Markdown files.'],
  ])('shows an error for %s and stays', (_name, files, message) => {
    render(<HomeDrop />)

    drop(...files)

    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(push).not.toHaveBeenCalled()
    expect(takeFiles('pdf')).toEqual([])
    expect(takeFiles('merge')).toEqual([])
  })
})

describe('HomeDrop', () => {
  it('opens a dropped folder, without the pictures next to its PDFs', async () => {
    render(<HomeDrop />)
    const paper = pdf()

    dropFolder(paper, file('cover.png', 'image/png'), file('notes.txt'))

    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith('/pdf-to-markdown'))
    expect(takeFiles('pdf')).toEqual([paper])
  })

  it('says so when a folder has nothing to open', async () => {
    render(<HomeDrop />)
    dropFolder(file('notes.txt'))
    expect(await screen.findByText(/directly in that folder/)).toBeInTheDocument()
    expect(push).not.toHaveBeenCalled()
  })

  it('leaves dragged text to the browser', () => {
    render(<HomeDrop />)
    expect(fireEvent.dragEnter(document.body, { dataTransfer: { types: ['text/plain'] } })).toBe(true)
    expect(screen.queryByRole('status', { name: 'Drop zone active' })).toBeNull()
  })

  it('clears the error once usable files arrive', () => {
    render(<HomeDrop />)
    drop(file('a.txt'))

    drop(md())

    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(push).toHaveBeenCalledWith('/merge-markdown')
  })

  it('does nothing for a drop without files', () => {
    render(<HomeDrop />)

    drop()

    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(push).not.toHaveBeenCalled()
  })

  it('stops the browser from opening a dropped file', () => {
    render(<HomeDrop />)

    // fireEvent returns false when the default was prevented
    expect(fireEvent.dragOver(document.body)).toBe(false)
    expect(drop(md())).toBe(false)
  })

  it('covers the page while files are over it', () => {
    render(<HomeDrop />)
    const inside = screen.getByRole('list')
    const over = () => screen.queryByRole('status', { name: 'Drop zone active' }) !== null

    fireEvent.dragEnter(document.body)
    fireEvent.dragEnter(inside) // Moving onto an element inside
    fireEvent.dragLeave(document.body)
    expect(over()).toBe(true)

    fireEvent.dragLeave(inside)
    expect(over()).toBe(false)

    fireEvent.dragEnter(document.body)
    drop()
    expect(over()).toBe(false)
  })

  it('stops listening once the page is left', () => {
    const { unmount } = render(<HomeDrop />)
    unmount()

    expect(drop(md())).toBe(true)
    expect(push).not.toHaveBeenCalled()
  })
})
