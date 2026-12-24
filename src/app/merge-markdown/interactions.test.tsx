/**
 * The merge page, driven through the DOM.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import JSZip from 'jszip'
import { StrictMode } from 'react'
import { render, screen, fireEvent, waitFor, within, createEvent, act } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { LogProvider } from '@/features/diagnostics/LogContext'
import * as loader from '@/features/merge-markdown/loadFiles'
import { handOffFiles, offerToMerge } from '@/lib/handoff'
import MergeMarkdownPage from './page'

const REORDER = 'application/x-file-reorder'
const MERGE = 'Merge Markdown'
const NEWLINE = 'An empty line'
const PAGE_BREAK = 'A line across the page (---)'

/** The input most recently opened by the page (captured instead of a real file dialog) */
let openedInput: HTMLInputElement | null = null
let downloads: { name: string; href: string }[] = []

beforeEach(() => {
  sessionStorage.clear()
  openedInput = null
  downloads = []
  URL.createObjectURL = vi.fn(() => 'blob:merged')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    if (this.type === 'file') openedInput = this
    // Checkboxes and radios keep their native behaviour
    else this.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ name: this.download, href: this.href })
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

const md = (name: string, content = `body of ${name}`, type = 'text/markdown') =>
  new File([content], name, { type })

const inFolder = (path: string, content?: string) => {
  const file = md(path.split('/').pop()!, content)
  Object.defineProperty(file, 'webkitRelativePath', { value: path })
  return file
}

const setup = () =>
  render(
    <LogProvider>
      <MergeMarkdownPage />
    </LogProvider>
  )

const button = (name: string) => screen.getByRole('button', { name })

/** "Select Markdown files" on the empty page, "Add files" after. A label query: role queries over 200 cards are slow. */
const addButton = () => screen.queryByText('Select Markdown files') ?? screen.getByLabelText('Add files')

/** Open a picker via its button and choose files in it */
function pick(files: File[]) {
  fireEvent.click(addButton())
  const input = openedInput!
  fireEvent.change(input, { target: { files } })
  return input
}

/** File names in card order */
const order = () =>
  Array.from(document.querySelectorAll('ol button[aria-label^="Remove "]'), (b) =>
    b.getAttribute('aria-label')!.slice('Remove '.length)
  )

const waitForOrder = (names: string[]) => waitFor(() => expect(order()).toEqual(names))

async function setupWith(...names: string[]) {
  const view = setup()
  pick(names.map((n) => md(n)))
  await waitForOrder(names)
  return view
}

const card = (name: string) =>
  screen.getByRole('button', { name: `Remove ${name}` }).closest<HTMLElement>('[draggable="true"]')!

const moveButton = (name: string, direction: 'earlier' | 'later') =>
  screen.getByRole('button', { name: new RegExp(`^Move ${name.replace('.', '\\.')} ${direction}`) })

const readBlob = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.readAsText(blob)
  })

/** Saving is async: wait for it to finish */
const clickMerge = () => act(async () => void fireEvent.click(button(MERGE)))


/** Covers the page while files are over the drop zone */
const dropIndicator = () => screen.queryByRole('status', { name: 'Drop zone active' })

const emptyHeading = () => screen.getByRole('button', { name: 'Select Markdown files' })

/** Click Merge and return the text that would be downloaded */
async function merge() {
  await clickMerge()
  const blob = vi.mocked(URL.createObjectURL).mock.lastCall![0] as Blob
  expect(blob.type).toBe('text/markdown')
  return readBlob(blob)
}

/** The order of "body of X" lines in the merged output */
const mergedOrder = async () => Array.from((await merge()).matchAll(/body of (\S+)/g), (m) => m[1])

/** The page body; drag events fired here bubble up to the drop zone */
const canvas = () => screen.getByRole('heading', { name: 'Merge Markdown' })

/** The message area is always there, so wait until it says something */
const filledAlert = (options?: { timeout: number }) =>
  waitFor(() => {
    const alert = screen.getByRole('alert')
    expect(alert).not.toBeEmptyDOMElement()
    return alert
  }, options)

const errorItems = () => within(screen.getByRole('alert')).getAllByRole('listitem').map((li) => li.textContent)

const transfer = () => {
  const data: Record<string, string> = {}
  return {
    types: [] as string[],
    effectAllowed: '',
    setData(type: string, value: string) {
      data[type] = value
      this.types.push(type)
    },
    getData: (type: string) => data[type] ?? '',
    setDragImage: vi.fn(),
  }
}

function dragOnto(source: string, target: string) {
  const dataTransfer = transfer()
  fireEvent.dragStart(card(source), { dataTransfer })
  fireEvent.dragEnter(card(target), { dataTransfer })
  fireEvent.dragOver(card(target), { dataTransfer })
  return dataTransfer
}

describe('move buttons', () => {
  const expectDisabled = (name: string, direction: 'earlier' | 'later', disabled: boolean) => {
    // aria-disabled, so that the button keeps the focus when its card reaches an end
    expect(moveButton(name, direction)).toHaveAttribute('aria-disabled', String(disabled))
    expect(moveButton(name, direction)).toBeEnabled()
  }

  it('disables moving past either end and labels the position', async () => {
    await setupWith('a.md', 'b.md', 'c.md')

    expectDisabled('a.md', 'earlier', true)
    expectDisabled('a.md', 'later', false)
    expectDisabled('b.md', 'earlier', false)
    expectDisabled('b.md', 'later', false)
    expectDisabled('c.md', 'later', true)
    expect(moveButton('b.md', 'later')).toHaveAccessibleName('Move b.md later (position 2 of 3)')

    fireEvent.click(moveButton('a.md', 'earlier'))
    fireEvent.click(moveButton('c.md', 'later'))
    expect(order()).toEqual(['a.md', 'b.md', 'c.md'])
    // Neither the announcement of moves nor the saved message has anything to say
    for (const status of screen.getAllByRole('status')) expect(status).toBeEmptyDOMElement()
  })

  it('disables both buttons for a single file', async () => {
    await setupWith('a.md')
    expectDisabled('a.md', 'earlier', true)
    expectDisabled('a.md', 'later', true)
  })

  it('keeps the focus on the button when the card reaches the end', async () => {
    await setupWith('a.md', 'b.md')
    moveButton('a.md', 'later').focus()

    fireEvent.click(moveButton('a.md', 'later'))

    expect(moveButton('a.md', 'later')).toHaveFocus()
    expect(moveButton('a.md', 'later')).toHaveAttribute('aria-disabled', 'true')
  })

  it.each([
    ['a.md', 'later', ['b.md', 'a.md', 'c.md']],
    ['b.md', 'earlier', ['b.md', 'a.md', 'c.md']],
    ['b.md', 'later', ['a.md', 'c.md', 'b.md']],
    ['c.md', 'earlier', ['a.md', 'c.md', 'b.md']],
  ] as const)('moving %s %s reorders the cards and the merged output', async (name, direction, expected) => {
    await setupWith('a.md', 'b.md', 'c.md')

    fireEvent.click(moveButton(name, direction))

    expect(order()).toEqual(expected)
    expect(await mergedOrder()).toEqual(expected)
  })
})

describe('drag to reorder', () => {
  it('marks the drag as a reorder move', async () => {
    await setupWith('a.md', 'b.md')
    const dataTransfer = transfer()

    fireEvent.dragStart(card('a.md'), { dataTransfer })

    expect(dataTransfer.types).toEqual([REORDER])
    expect(dataTransfer.effectAllowed).toBe('move')
  })

  it('shows the card under the pointer until the drag ends', async () => {
    await setupWith('a.md', 'b.md')
    const copy = () => document.querySelector<HTMLElement>('.drag-copy')

    const dataTransfer = dragOnto('a.md', 'b.md')
    expect(copy()).toHaveTextContent('a.md')
    expect(dataTransfer.setDragImage).toHaveBeenCalled()

    fireEvent.dragEnd(card('a.md'), { dataTransfer })
    expect(copy()).not.toBeInTheDocument()
  })

  it.each([
    ['a.md', 'c.md', ['b.md', 'c.md', 'a.md']],
    ['c.md', 'a.md', ['c.md', 'a.md', 'b.md']],
    ['b.md', 'a.md', ['b.md', 'a.md', 'c.md']],
  ])('dragging %s onto %s reorders cards and merged output', async (source, target, expected) => {
    await setupWith('a.md', 'b.md', 'c.md')

    const dataTransfer = dragOnto(source, target)
    // Reorders live, before the drop
    expect(order()).toEqual(expected)
    expect(dropIndicator()).toBeNull()

    fireEvent.drop(card(source), { dataTransfer })
    fireEvent.dragEnd(card(source), { dataTransfer })

    expect(order()).toEqual(expected)
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(await mergedOrder()).toEqual(expected)
  })

  it('moves a card once while the pointer stays on it, and again when it comes back', async () => {
    await setupWith('a.md', 'b.md')

    const dataTransfer = dragOnto('a.md', 'b.md')
    fireEvent.dragOver(card('b.md'), { dataTransfer })
    expect(order()).toEqual(['b.md', 'a.md'])

    fireEvent.dragLeave(card('b.md'), { dataTransfer })
    fireEvent.dragOver(card('b.md'), { dataTransfer })
    expect(order()).toEqual(['a.md', 'b.md'])
  })

  it('restores the order when the drag ends without a drop', async () => {
    await setupWith('a.md', 'b.md')

    const dataTransfer = dragOnto('a.md', 'b.md')
    expect(order()).toEqual(['b.md', 'a.md'])
    fireEvent.dragEnd(card('a.md'), { dataTransfer })

    expect(order()).toEqual(['a.md', 'b.md'])
    expect(await mergedOrder()).toEqual(['a.md', 'b.md'])
  })

  it('keeps the new order when a card is dropped on the canvas outside the cards', async () => {
    await setupWith('a.md', 'b.md')

    const dataTransfer = dragOnto('a.md', 'b.md')
    fireEvent.drop(canvas(), { dataTransfer })
    fireEvent.dragEnd(card('a.md'), { dataTransfer })

    expect(order()).toEqual(['b.md', 'a.md'])
    expect(await mergedOrder()).toEqual(['b.md', 'a.md'])
  })

  it('does not reorder when a card is dragged over itself', async () => {
    await setupWith('a.md', 'b.md')
    dragOnto('a.md', 'a.md')
    expect(order()).toEqual(['a.md', 'b.md'])
  })

  it('ignores a file drag passing over a card', async () => {
    await setupWith('a.md', 'b.md')

    fireEvent.dragOver(card('b.md'), { dataTransfer: { types: ['Files'] } })

    expect(order()).toEqual(['a.md', 'b.md'])
  })

  it.each(['dragEnter', 'dragOver'] as const)('%s with a reorder drag does not show the drop overlay', (event) => {
    setup()
    fireEvent[event](canvas(), { dataTransfer: { types: [REORDER] } })
    expect(dropIndicator()).toBeNull()
  })
})

describe('drag overlay', () => {
  const fileDrag = { types: ['Files'] }

  /** jsdom has no DragEvent, so relatedTarget has to be set by hand */
  function leaveTowards(relatedTarget: Node) {
    const event = createEvent.dragLeave(canvas(), { dataTransfer: fileDrag })
    Object.defineProperty(event, 'relatedTarget', { value: relatedTarget })
    fireEvent(canvas(), event)
  }

  it('shows for a file drag, stays while moving inside, hides when leaving', () => {
    setup()

    fireEvent.dragEnter(canvas(), { dataTransfer: fileDrag })
    expect(dropIndicator()).not.toBeNull()

    leaveTowards(emptyHeading())
    expect(dropIndicator()).not.toBeNull()

    leaveTowards(document.body)
    expect(dropIndicator()).toBeNull()
  })

  it('sets the copy drop effect and cancels the browser default', () => {
    setup()
    const dataTransfer = { types: ['Files'], dropEffect: 'none' }
    const event = createEvent.dragOver(canvas(), { dataTransfer })

    fireEvent(canvas(), event)

    expect(event.defaultPrevented).toBe(true)
    expect(dataTransfer.dropEffect).toBe('copy')
  })

  it('hides after a drop', () => {
    setup()
    fireEvent.dragEnter(canvas(), { dataTransfer: fileDrag })
    fireEvent.drop(canvas(), { dataTransfer: { types: ['Files'], items: [], files: [] } })
    expect(dropIndicator()).toBeNull()
  })
})

describe('empty state', () => {
  const choose = () => button('Select Markdown files')

  it.each([
    ['click', (user: UserEvent) => user.click(choose())],
    ['Enter', (user: UserEvent) => (choose().focus(), user.keyboard('{Enter}'))],
    ['Space', (user: UserEvent) => (choose().focus(), user.keyboard(' '))],
  ])('%s on the big button opens a multi-file markdown picker', async (_, activate) => {
    const user = userEvent.setup()
    setup()
    await activate(user)

    expect(openedInput).toHaveAttribute('accept', '.md,.markdown')
    expect(openedInput).toHaveAttribute('multiple')

    fireEvent.change(openedInput!, { target: { files: [md('a.md')] } })
    await waitForOrder(['a.md'])
  })

  it('ignores other keys', async () => {
    const user = userEvent.setup()
    setup()
    choose().focus()
    await user.keyboard('a')
    expect(openedInput).toBeNull()
  })
})

describe('folder picker', () => {
  const resettable = (input: HTMLInputElement) =>
    Object.defineProperty(input, 'value', { configurable: true, writable: true, value: 'C:\\fakepath\\docs' })

  it('adds only the immediate markdown files, in picker order, and resets the input', async () => {
    setup()
    fireEvent.click(button('Select a folder'))
    const input = openedInput!
    resettable(input)

    fireEvent.change(input, {
      target: {
        files: [
          inFolder('docs/b.md'),
          inFolder('docs/sub/deep.md'),
          inFolder('docs/image.png'),
          inFolder('docs/A.MARKDOWN'),
        ],
      },
    })

    await waitForOrder(['b.md', 'A.MARKDOWN'])
    await waitFor(() => expect(input.value).toBe(''))
    expect(errorItems()).toEqual([
      '1 file(s) skipped because they are not Markdown.',
      '1 subfolder(s) skipped. Only files directly inside a folder are added.',
    ])
  })

  it('shows an error and resets the input when the folder has no immediate markdown', async () => {
    setup()
    fireEvent.click(button('Select a folder'))
    const input = openedInput!
    resettable(input)

    fireEvent.change(input, { target: { files: [inFolder('docs/sub/deep.md'), inFolder('docs/x.txt')] } })

    expect(await filledAlert()).toHaveTextContent('No files were added:')
    expect(errorItems()).toEqual([
      'No Markdown (.md or .markdown) files found in the selected folder',
      '1 subfolder(s) skipped. Only files directly inside a folder are added.',
    ])
    expect(order()).toEqual([])
    expect(input.value).toBe('')
  })

  it('resets the file picker after adding files', async () => {
    setup()
    fireEvent.click(button('Select Markdown files'))
    const input = openedInput!
    resettable(input)

    fireEvent.change(input, { target: { files: [md('a.md')] } })

    await waitFor(() => expect(input.value).toBe(''))
  })
})

describe('dropping files', () => {
  it('adds files dropped on top of a card and closes the overlay', async () => {
    await setupWith('a.md')

    fireEvent.dragEnter(card('a.md'), { dataTransfer: { types: ['Files'] } })
    expect(dropIndicator()).not.toBeNull()
    fireEvent.drop(card('a.md'), { dataTransfer: { types: ['Files'], items: [], files: [md('b.md')] } })

    await waitForOrder(['a.md', 'b.md'])
    expect(dropIndicator()).toBeNull()
  })

  it('adds plain files and reports the ones that are not markdown', async () => {
    setup()

    fireEvent.drop(canvas(), {
      dataTransfer: {
        types: ['Files'],
        items: [{ webkitGetAsEntry: () => ({ isFile: true, isDirectory: false }) }],
        files: [md('a.md'), md('notes.txt', 'x', 'text/plain')],
      },
    })

    await waitForOrder(['a.md'])
    expect(errorItems()).toEqual(['notes.txt: Not a markdown file'])
  })

  it('does nothing for a drop without files', () => {
    setup()
    fireEvent.drop(canvas(), { dataTransfer: { types: ['Files'], items: [], files: [] } })
    expect(order()).toEqual([])
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })
})

describe('dropping folders', () => {
  interface Entry {
    name: string
    isFile: boolean
    isDirectory: boolean
    file?: (ok: (f: File) => void, fail: (e: Error) => void) => void
    createReader?: () => { readEntries: (ok: (batch: Entry[]) => void, fail: (e: Error) => void) => void }
  }

  const fileEntry = (name: string): Entry => ({
    name,
    isFile: true,
    isDirectory: false,
    file: (ok) => ok(md(name)),
  })

  /** A directory whose reader hands out the given batches, then an empty one */
  const dirEntry = (name: string, ...batches: Entry[][]): Entry => ({
    name,
    isFile: false,
    isDirectory: true,
    createReader: () => {
      let next = 0
      return { readEntries: (ok) => void setTimeout(() => ok(batches[next++] ?? []), 0) }
    },
  })

  const drop = (...entries: Entry[]) =>
    fireEvent.drop(canvas(), {
      dataTransfer: { types: ['Files'], items: entries.map((entry) => ({ webkitGetAsEntry: () => entry })), files: [] },
    })

  it('reads every batch, keeps loose markdown files and ignores subfolders', async () => {
    setup()
    const sub = dirEntry('sub.md', [fileEntry('deep.md')])

    drop(
      dirEntry('docs', [fileEntry('one.md'), sub], [fileEntry('two.MARKDOWN'), fileEntry('pic.png')], [fileEntry('three.md')]),
      fileEntry('loose.md'),
      fileEntry('loose.txt')
    )

    // Item order, then by name inside a folder
    await waitForOrder(['one.md', 'three.md', 'two.MARKDOWN', 'loose.md'])
    expect(errorItems()).toEqual([
      '2 file(s) skipped because they are not Markdown.',
      '1 subfolder(s) skipped. Only files directly inside a folder are added.',
    ])
  })

  it('reads several folders', async () => {
    setup()
    drop(dirEntry('x', [fileEntry('x1.md')]), dirEntry('y', [fileEntry('y1.md')]))
    await waitForOrder(['x1.md', 'y1.md'])
  })

  it.each([
    ['only other files', dirEntry('docs', [fileEntry('a.txt')]), []],
    [
      'only subfolders',
      dirEntry('docs', [dirEntry('sub', [fileEntry('deep.md')])]),
      ['1 subfolder(s) skipped. Only files directly inside a folder are added.'],
    ],
    ['nothing', dirEntry('docs'), []],
  ])('shows an error for a folder with %s', async (_, folder, also) => {
    setup()
    drop(folder)

    expect(await filledAlert()).toHaveTextContent('No files were added:')
    expect(errorItems()).toEqual(['No Markdown (.md or .markdown) files found in the dropped folder', ...also])
    expect(order()).toEqual([])
  })

  it('keeps the readable files and names the one that fails to read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    setup()
    const broken: Entry = { ...fileEntry('broken.md'), file: (_, fail) => fail(new Error('nope')) }

    drop(dirEntry('docs', [broken, fileEntry('ok.md')]))

    await waitForOrder(['ok.md'])
    expect(screen.getByRole('alert')).toHaveTextContent('broken.md: Failed to read file')
  })
})

describe('upload errors', () => {
  const txt = (i: number) => md(`bad${i}.txt`, 'x', 'text/plain')

  it('lists wrong-type files and can be dismissed', async () => {
    setup()
    pick([md('x.pdf', 'x', 'application/pdf'), md('y.md', 'a\0b')])

    expect(await filledAlert()).toHaveTextContent('2 problems with the selected files:')
    expect(errorItems()).toEqual(['x.pdf: Not a markdown file', 'y.md: Not a text file'])

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })

  it.each([
    [10, 10, null],
    [13, 11, 'and 3 more'],
  ])('with %i errors shows %i lines', async (count, lines, last) => {
    setup()
    pick(Array.from({ length: count }, (_, i) => txt(i)))

    expect(await filledAlert()).toHaveTextContent(`${count} problems with the selected files:`)
    expect(errorItems()).toHaveLength(lines)
    expect(errorItems()[0]).toBe('bad0.txt: Not a markdown file')
    if (last) expect(errorItems().at(-1)).toBe(last)
  })

  it('is replaced by the result of the next upload', async () => {
    setup()
    pick([txt(1)])
    await filledAlert()

    pick([md('a.md')])

    await waitForOrder(['a.md'])
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })

  it('reports a file that cannot be read', async () => {
    vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(function (this: FileReader) {
      this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>)
    })
    setup()

    pick([md('a.md')])

    expect(await filledAlert()).toHaveTextContent('a.md: Failed to read file')
    expect(order()).toEqual([])
  })

  const many = (count: number) => Array.from({ length: count }, (_, i) => md(`f${i}.md`, 'x'))
  const limit = (n: number) => `Maximum 200 files allowed. ${n} file(s) skipped.`

  it('adds the first 200 files and says how many were skipped, then rejects further ones', async () => {
    setup()
    pick(many(205))

    await filledAlert({ timeout: 5000 })
    expect(order()).toHaveLength(200)
    expect(order().at(-1)).toBe('f199.md')
    expect(errorItems()).toEqual([limit(5)])
    expect(screen.getByText(/^200 of 200 files, /)).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Dismiss'))
    pick([md('late.md')])

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(limit(1)))
    expect(order()).toHaveLength(200)
  })

  it('does not let rejected files use up the 200 file slots', async () => {
    setup()
    pick([txt(0), ...many(200)])

    await filledAlert({ timeout: 5000 })
    expect(order()).toHaveLength(200)
    expect(errorItems()).toEqual(['bad0.txt: Not a markdown file'])
  })

  it('applies the 200 limit across two uploads started back to back', async () => {
    setup()
    pick(many(150))
    pick(many(100))

    // A plain query: polling by role over this many cards is slow enough to starve the file reads
    await waitFor(() => expect(order()).toHaveLength(200), { timeout: 5000 })
    expect(errorItems()).toEqual([limit(50)])
    expect(order().at(-1)).toBe('f49.md')
  })
})

describe('controls', () => {
  const radio = (name: string) => screen.getByRole('radio', { name })
  const checkbox = () => screen.getByRole('checkbox', { name: /File names as headings/ })
  /** Named after what it will do: "Sort Z to A" only while the files are sorted A to Z */
  const sortButton = () => screen.getByRole('button', { name: /^Sort (A to Z|Z to A)$/ })

  it('starts with headers on, newline separator and no sort', async () => {
    await setupWith('a.md', 'b.md')
    expect(checkbox()).toBeChecked()
    expect(radio(NEWLINE)).toBeChecked()
    expect(radio(PAGE_BREAK)).not.toBeChecked()
    expect(sortButton()).toHaveAccessibleName('Sort A to Z')
  })

  it('switches the separator', async () => {
    await setupWith('a.md')

    fireEvent.click(radio(PAGE_BREAK))
    expect(radio(PAGE_BREAK)).toBeChecked()
    expect(radio(NEWLINE)).not.toBeChecked()

    fireEvent.click(radio(NEWLINE))
    expect(radio(NEWLINE)).toBeChecked()
  })

  it('toggles headers', async () => {
    await setupWith('a.md')
    fireEvent.click(checkbox())
    expect(checkbox()).not.toBeChecked()
    fireEvent.click(checkbox())
    expect(checkbox()).toBeChecked()
  })

  it('cycles the sort button A→Z, Z→A, A→Z', async () => {
    setup()
    pick(['file10.md', 'File2.md', 'alpha.md'].map((n) => md(n)))
    await waitForOrder(['file10.md', 'File2.md', 'alpha.md'])
    const ascending = ['alpha.md', 'File2.md', 'file10.md']
    const descending = [...ascending].reverse()

    for (const [expected, nextLabel] of [
      [ascending, 'Sort Z to A'],
      [descending, 'Sort A to Z'],
      [ascending, 'Sort Z to A'],
    ] as const) {
      fireEvent.click(sortButton())
      expect(order()).toEqual(expected)
      expect(sortButton()).toHaveAccessibleName(nextLabel)
    }
    expect(await mergedOrder()).toEqual(ascending)
  })

  it.each([
    ['an arrow button', () => fireEvent.click(moveButton('d.md', 'earlier'))],
    ['a drop', () => fireEvent.drop(card('d.md'), { dataTransfer: dragOnto('d.md', 'b.md') })],
  ])('a manual move with %s drops the sort, and later uploads are appended', async (_, move) => {
    await setupWith('b.md', 'd.md')
    fireEvent.click(sortButton())
    expect(sortButton()).toHaveAccessibleName('Sort Z to A')

    move()
    expect(order()).toEqual(['d.md', 'b.md'])
    expect(sortButton()).toHaveAccessibleName('Sort A to Z')

    pick([md('c.md')])
    await waitForOrder(['d.md', 'b.md', 'c.md'])
  })

  it('keeps the sort when a drag is cancelled', async () => {
    await setupWith('b.md', 'd.md')
    fireEvent.click(sortButton())

    const dataTransfer = dragOnto('d.md', 'b.md')
    fireEvent.dragEnd(card('d.md'), { dataTransfer })

    expect(order()).toEqual(['b.md', 'd.md'])
    expect(sortButton()).toHaveAccessibleName('Sort Z to A')
  })

  it('offers merging and clearing only when there are files', async () => {
    setup()
    const merging = () => screen.queryByRole('button', { name: MERGE })
    const clearing = () => screen.queryByRole('button', { name: 'Clear all' })
    expect(merging()).not.toBeInTheDocument()
    expect(clearing()).not.toBeInTheDocument()
    pick([md('a.md')])
    await waitForOrder(['a.md'])

    await clickMerge()
    expect(downloads).toEqual([{ name: 'merged.md', href: 'blob:merged' }])

    fireEvent.click(button('Back to the files'))
    fireEvent.click(button('Clear all'))
    expect(order()).toEqual([])
    expect(merging()).not.toBeInTheDocument()
    expect(clearing()).not.toBeInTheDocument()
  })
})

describe('merging', () => {
  it.each([
    [NEWLINE, true, '# one\n\n  first\n\n# Two.v2\n\n## second\n\nmore'],
    [PAGE_BREAK, true, '# one\n\n  first\n\n---\n\n# Two.v2\n\n## second\n\nmore'],
    [NEWLINE, false, '  first\n\n## second\n\nmore'],
    [PAGE_BREAK, false, '  first\n\n---\n\n## second\n\nmore'],
  ])('%s separator, headers %s', async (separator, headers, expected) => {
    setup()
    pick([md('one.md', '\n  first  \n\n'), md('Two.v2.MARKDOWN', '## second\n\nmore\n')])
    await waitForOrder(['one.md', 'Two.v2.MARKDOWN'])

    fireEvent.click(screen.getByRole('radio', { name: separator }))
    if (!headers) fireEvent.click(screen.getByRole('checkbox', { name: /File names as headings/ }))

    expect(await merge()).toBe(expected)
  })

  it('downloads merged.md and keeps the files', async () => {
    await setupWith('a.md', 'b.md')

    await clickMerge()

    expect(downloads).toEqual([{ name: 'merged.md', href: 'blob:merged' }])
    expect(document.querySelector('a[download]')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: '2 files merged' })).toBeInTheDocument()

    await act(async () => void fireEvent.click(button('Download again')))
    expect(downloads).toHaveLength(2)

    fireEvent.click(button('Back to the files'))
    expect(order()).toEqual(['a.md', 'b.md'])
  })

  it('downloads an empty merge', async () => {
    setup()
    pick([md('empty.md', '')])
    await waitForOrder(['empty.md'])
    fireEvent.click(screen.getByRole('checkbox', { name: /File names as headings/ }))

    expect(await merge()).toBe('')
    expect(downloads).toHaveLength(1)
  })

  it('tells the user when the download fails, and keeps the files', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await setupWith('a.md')
    vi.mocked(URL.createObjectURL).mockImplementation(() => {
      throw new Error('blocked')
    })

    fireEvent.click(button(MERGE))

    expect(await filledAlert()).toHaveTextContent('The merged file was not saved:')
    expect(errorItems()).toEqual(['Something went wrong while saving. Please try again.'])
    expect(downloads).toEqual([])
    expect(order()).toEqual(['a.md'])
  })
})

describe('saving through the save dialog', () => {
  const picker = vi.fn()
  const closed = new DOMException('The user aborted a request.', 'AbortError')

  beforeEach(() => {
    picker.mockReset()
    Object.assign(window, { showSaveFilePicker: picker })
  })

  afterEach(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker
  })

  it('writes the merged file once', async () => {
    const write = vi.fn(async (_: Blob) => {})
    const close = vi.fn(async () => {})
    picker.mockResolvedValue({ createWritable: async () => ({ write, close }) })
    await setupWith('a.md')

    fireEvent.click(button(MERGE))

    await waitFor(() => expect(close).toHaveBeenCalled())
    expect(picker).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledTimes(1)
    expect(await readBlob(write.mock.calls[0][0])).toBe('# a\n\nbody of a.md')
    expect(downloads).toEqual([])
  })

  it('shows no alert when the dialog is closed', async () => {
    picker.mockRejectedValue(closed)
    await setupWith('a.md')

    await act(async () => {
      fireEvent.click(button(MERGE))
    })

    expect(picker).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(downloads).toEqual([])
  })

  it('does not open a second dialog while one is open', async () => {
    let cancel = (_: unknown) => {}
    picker.mockImplementation(() => new Promise((_, reject) => (cancel = reject)))
    await setupWith('a.md')

    fireEvent.click(button(MERGE))
    fireEvent.click(button(MERGE))
    expect(picker).toHaveBeenCalledTimes(1)

    await act(async () => cancel(closed))
    fireEvent.click(button(MERGE))
    expect(picker).toHaveBeenCalledTimes(2)
  })
})

describe('Clear All', () => {
  it('removes files and errors and resets the sort, keeping merge options', async () => {
    setup()
    pick([md('b.md'), md('a.md'), md('x.txt', 'x', 'text/plain')])
    await filledAlert()
    fireEvent.click(button('Sort A to Z'))
    fireEvent.click(screen.getByRole('radio', { name: PAGE_BREAK }))

    fireEvent.click(button('Clear all'))

    expect(order()).toEqual([])
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(emptyHeading()).toBeInTheDocument()

    pick([md('d.md'), md('c.md')])
    await waitForOrder(['d.md', 'c.md'])
    expect(button('Sort A to Z')).toBeEnabled()
    expect(screen.getByRole('radio', { name: PAGE_BREAK })).toBeChecked()
  })
})

describe('card previews', () => {
  it('renders markdown with links as plain text and images as their alt text', async () => {
    setup()
    pick([
      md(
        'p.md',
        '# Title\n\nSee [the site](https://example.com) and https://auto.example.com\n\n![a cat](cat.png)\n\n![](dog.png)\n\n| h |\n| - |\n| cell |'
      ),
    ])
    await waitForOrder(['p.md'])
    const preview = within(card('p.md'))

    expect(preview.getByRole('heading', { name: 'Title', hidden: true })).toBeInTheDocument()
    expect(preview.getByText('the site').tagName).toBe('SPAN')
    expect(preview.getByText('https://auto.example.com').tagName).toBe('SPAN')
    expect(preview.getByText('[Image: a cat]')).toBeInTheDocument()
    expect(preview.getByText('[Image: no description]')).toBeInTheDocument()
    expect(preview.getByRole('table', { hidden: true })).toBeInTheDocument()
    expect(card('p.md').querySelector('a, img')).toBeNull()
    expect(preview.getByTitle('p.md')).toHaveTextContent('p.md')
  })

  it.each([
    [0, '0 Bytes'],
    [1536, '1.50 KB'],
  ])('shows the size of a %i byte file as %s', async (bytes, label) => {
    setup()
    pick([md('s.md', 'x'.repeat(bytes))])
    await waitForOrder(['s.md'])
    expect(within(card('s.md')).getByText(label)).toBeInTheDocument()
  })
})

describe('files handed over from the PDF page', () => {
  const images = (body: string) => ({ 'r_images/x.png': new Blob([body], { type: 'image/png' }) })

  const unzip = async (blob: Blob) =>
    JSZip.loadAsync(
      await new Promise<ArrayBuffer>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as ArrayBuffer)
        reader.readAsArrayBuffer(blob)
      })
    )

  it('adds them once, in the given order, even in StrictMode', async () => {
    offerToMerge([{ name: 'b.md', content: 'body of b' }, { name: 'a.md', content: 'body of a' }])
    render(
      <StrictMode>
        <LogProvider>
          <MergeMarkdownPage />
        </LogProvider>
      </StrictMode>
    )

    await waitForOrder(['b.md', 'a.md'])
    pick([md('c.md')])
    await waitForOrder(['b.md', 'a.md', 'c.md'])
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })

  it('adds raw files from the home page with the usual checks, once', async () => {
    handOffFiles('merge', [md('a.md'), md('notes.txt')])
    render(
      <StrictMode>
        <LogProvider>
          <MergeMarkdownPage />
        </LogProvider>
      </StrictMode>
    )

    await waitForOrder(['a.md'])
    expect(errorItems()).toEqual(['notes.txt: Not a markdown file'])
  })

  it('applies the usual limits', async () => {
    offerToMerge(Array.from({ length: 201 }, (_, i) => ({ name: `f${i}.md`, content: 'x' })))
    setup()

    await filledAlert({ timeout: 5000 })
    expect(order()).toHaveLength(200)
  })

  it('downloads merged.zip with the images, keeping same-named ones apart', async () => {
    offerToMerge([
      { name: 'a.md', content: '![](r_images/x.png)', images: images('first') },
      { name: 'b.md', content: '![](r_images/x.png)', images: images('second') },
    ])
    setup()
    await waitForOrder(['a.md', 'b.md'])

    fireEvent.click(button(MERGE))

    await waitFor(() => expect(downloads.map((d) => d.name)).toEqual(['merged.zip']))
    const zip = await unzip(vi.mocked(URL.createObjectURL).mock.lastCall![0] as Blob)
    expect(await zip.file('merged.md')!.async('string')).toBe(
      '# a\n\n![](r_images/x.png)\n\n# b\n\n![](r_images_2/x.png)'
    )
    expect(await zip.file('r_images/x.png')!.async('string')).toBe('first')
    expect(await zip.file('r_images_2/x.png')!.async('string')).toBe('second')
  })

  it('opens the save dialog straight from the click, and survives a failed save', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const write = vi.fn(async (_: Blob) => {})
    write.mockRejectedValueOnce(new Error('boom'))
    const picker = vi.fn(async (_: unknown) => ({ createWritable: async () => ({ write, close: async () => {} }) }))
    Object.assign(window, { showSaveFilePicker: picker })
    try {
      offerToMerge([{ name: 'a.md', content: 'x', images: images('i') }])
      setup()
      await waitForOrder(['a.md'])

      fireEvent.click(button(MERGE))
      expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'merged.zip' }))
      expect(await filledAlert()).toHaveTextContent('The merged file was not saved:')

      fireEvent.click(button(MERGE))
      await waitFor(() => expect(write).toHaveBeenCalledTimes(2))
      expect((await unzip(write.mock.calls[1][0])).file('merged.md')).not.toBeNull()
      await waitFor(() => expect(screen.getByRole('alert')).toBeEmptyDOMElement())
    } finally {
      delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker
    }
  })
})

describe('an upload that fails unexpectedly', () => {
  it('says so and leaves later uploads working', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(loader, 'loadFiles').mockRejectedValueOnce(new Error('boom'))
    setup()

    pick([md('a.md')])
    expect(await filledAlert()).toHaveTextContent('The files were not added:')

    pick([md('b.md')])
    await waitForOrder(['b.md'])
  })
})
