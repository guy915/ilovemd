/**
 * Tests for the PDF to Markdown page. They use it only through the DOM and mock only the outside
 * edge (fetch, the save dialog, object URLs and timers), so they don't depend on the code behind it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import JSZip from 'jszip'
import PdfToMarkdownPage from './page'
import { LogProvider } from '@/features/diagnostics/LogContext'
import { conversionRun } from '@/features/pdf-to-markdown/conversion'
import { handOffFiles, takeFiles, takeForMerge } from '@/lib/handoff'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

const MODAL = 'https://converter.modal.run'
const MB = 1024 * 1024
const GEMINI_KEY = 'gemini_key_0123456789'
const MARKER_KEY = 'marker-key-123'
const BLANK_PDF = 'No text was found in this file. It may be blank.'

const DEFAULT_OPTIONS = {
  paginate: false,
  pageFormat: 'none',
  page_range: '',
  keep_headers_footers: false,
  use_llm: false,
  disable_image_extraction: false,
  describe_images: false,
  redo_inline_math: false,
  datalab_mode: 'balanced',
  output_format: 'markdown',
}

const marker = (page: number) => `{${page}}${'-'.repeat(48)}`
const PAGED = `${marker(0)}\n\nOne\n\n${marker(1)}\n\nTwo`

// ---------------------------------------------------------------------------
// Fake conversion services
// ---------------------------------------------------------------------------

interface Call {
  url: string
  method: string
  init: RequestInit
}

type Reply = Record<string, unknown> | Response

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const done = (markdown: string, images?: Record<string, string>) => ({
  success: true,
  status: 'complete',
  markdown,
  ...(images ? { images } : {}),
})
const processing = () => ({ success: true, status: 'processing' })
const jobError = (error: string) => ({ success: true, status: 'error', error })
/** A job that is still running at the first status check and done at the second */
const slow = (reply: Reply) => {
  let checks = 0
  return () => (++checks === 1 ? processing() : reply)
}

let calls: Call[]
/** Answer to the next status checks of a file's job, keyed by the uploaded file name */
let jobs: Record<string, () => Reply>
/** Replaces the submit response of a file when it returns one */
let submits: Record<string, (form: FormData) => Response | undefined>

function installFetch() {
  const names: string[] = []
  const reply = (r: Reply) => (r instanceof Response ? r : json(r))
  const poll = (id: string) => {
    const name = names[Number(id)]
    return reply(jobs[name] ? jobs[name]() : done(`# ${name}`))
  }
  const accept = (name: string, form: FormData, url: (id: number) => string) => {
    const replaced = submits[name]?.(form)
    if (replaced) return replaced
    const id = names.push(name) - 1
    return json({ success: true, request_id: String(id), request_check_url: url(id) })
  }

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = String(input)
      const method = init.method ?? 'GET'
      calls.push({ url, method, init })
      const form = init.body instanceof FormData ? init.body : null
      const fileName = () => (form!.get('file') as File).name

      if (url === '/api/marker/local' && method === 'POST') {
        return accept(fileName(), form!, id => `${MODAL}/status/${id}`)
      }
      if (url === '/api/marker' && method === 'POST') {
        const name = form!.get('file') ? fileName() : String(form!.get('fileReference'))
        return accept(name, form!, id => `https://www.datalab.to/check/${id}`)
      }
      if (url.startsWith('/api/marker?checkUrl=')) {
        return poll(decodeURIComponent(url.split('=')[1]).split('/').pop()!)
      }
      if (url.startsWith(`${MODAL}/status/`)) return poll(url.split('/').pop()!)
      if (url.startsWith(`${MODAL}/cancel/`)) return json({ success: true })
      if (url === '/api/marker/token') return json({ token: 'upload-token' })
      if (url === `${MODAL}/marker`) {
        const id = names.push(fileName()) - 1
        return json({ request_id: String(id), request_check_url: `/status/${id}` })
      }
      if (url === '/api/marker/upload-url') {
        return json({ success: true, upload_url: 'https://storage.example/put', file_id: 'f1', reference: 'ref-1' })
      }
      if (url === 'https://storage.example/put') return new Response('', { status: 200 })
      throw new Error(`Unexpected request: ${method} ${url}`)
    })
  )
}

const submitsTo = (url: string) => calls.filter(c => c.url === url && c.method === 'POST')
const cancels = () => calls.filter(c => c.url.startsWith(`${MODAL}/cancel/`))
const formOf = (call: Call) => call.init.body as FormData
const optionsOf = (call: Call) => JSON.parse(formOf(call).get('options') as string)

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

// Captured before timers are faked, to let real async work (imports, ZIP) proceed
const realSetTimeout = globalThis.setTimeout

async function tick(ms = 100) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
    await new Promise(resolve => realSetTimeout(resolve, 0))
  })
}

/** Advance fake time until the assertion passes */
async function until(assertion: () => void) {
  for (let i = 0; i < 300; i++) {
    try {
      assertion()
      return
    } catch {
      await tick()
    }
  }
  assertion()
}

const sees = (text: string | RegExp) => until(() => expect(screen.getByText(text)).toBeInTheDocument())

// ---------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------

const renderPage = () =>
  render(
    <LogProvider>
      <PdfToMarkdownPage />
    </LogProvider>
  )

function pdf(name: string, { path, size, type = 'application/pdf' }: { path?: string; size?: number; type?: string } = {}) {
  const file = new File(['%PDF-1.4'], name, { type })
  if (path) Object.defineProperty(file, 'webkitRelativePath', { value: path })
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size })
  return file
}

const pickFiles = (...files: File[]) =>
  fireEvent.change(screen.getByTestId('file-input'), { target: { files } })
/** The options come with the first file */
const renderOptions = () => {
  const view = renderPage()
  pickFiles(pdf('options.pdf'))
  return view
}
const pickFolder = (...files: File[]) =>
  fireEvent.change(screen.getByTestId('folder-input'), { target: { files } })
/** The heading over the added files, or undefined when there are none */
const selection = () =>
  screen.queryByRole('heading', { name: /^\d+ PDFs?( from ".*")?$/ })?.textContent ?? undefined

const dragging = (files: File[] = [], items?: unknown[]) => ({
  dataTransfer: { types: ['Files'], files, items },
})

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const queryButton = (name: string | RegExp) => screen.queryByRole('button', { name })
const CONVERT = /^Convert (to Markdown|\d+ PDFs)$/
const convertButton = () => button(CONVERT)
const click = (name: string | RegExp) => fireEvent.click(button(name))
const convert = () => fireEvent.click(convertButton())

/** The button that downloads everything that is finished */
const DOWNLOAD = /^Download( all \d+| the (\d+ )?finished( one)?)?$/
const downloadButton = () => button(DOWNLOAD)
const download = () => fireEvent.click(downloadButton())

const freeButton = () => screen.getByRole('radio', { name: /^Free/ })
const paidButton = () => screen.getByRole('radio', { name: /^Paid/ })

const checkbox = (name: RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement
const between = () => screen.getByLabelText('Between pages') as HTMLSelectElement
const setBetween = (value: string) => fireEvent.change(between(), { target: { value } })
const quality = (name: string) => screen.getByRole('radio', { name: new RegExp(`^${name}`) })
const math = () => checkbox(/^Recheck equations/)
const llm = () => checkbox(/^Improve with Gemini/)
const descriptions = () => checkbox(/^Describe images/)
const pageRange = () => screen.getByLabelText('Pages to convert') as HTMLInputElement

const geminiInput = () => screen.getByLabelText('Gemini API key') as HTMLInputElement
const markerInput = () => screen.getByLabelText('Datalab API key') as HTMLInputElement
const type = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } })

const storedOptions = () => JSON.parse(localStorage.getItem('markerOptions')!)

/** The title of the run, over its files */
const headline = () => document.querySelector('h1')!.textContent
const shows = (text: string) => until(() => expect(headline()).toBe(text))
/** A file's entry in the list of the run */
const row = (name: string) => screen.getByTitle(name).closest('li')!
const runList = () => screen.queryByRole('list', { name: 'Conversions' })
/** One PDF, sent and being converted */
const converting = (name = 'a.pdf') =>
  until(() => {
    expect(headline()).toBe('Converting 1 PDF')
    expect(row(name)).toHaveTextContent('Converting,')
  })
/** A run that is still going, with `finished` of `total` files done or failed */
const progress = (finished: number, total: number) =>
  until(() => {
    expect(headline()).toBe(`Converting ${total} PDFs`)
    expect(screen.getByText(new RegExp(`^${finished} of ${total} finished`))).toBeInTheDocument()
  })

// ---------------------------------------------------------------------------
// Downloads
// ---------------------------------------------------------------------------

const readText = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })

/** Capture downloads made through a temporary link (no File System Access API) */
let linkDownloads: { name: string; href: string }[]
let objectUrlBlobs: Blob[]

function installSavePicker() {
  const written: (string | Blob)[] = []
  const close = vi.fn(async () => {})
  const picker = vi.fn(async (_options: { suggestedName: string; types: unknown[] }) => ({
    createWritable: async () => ({
      write: async (data: string | Blob) => {
        written.push(data)
      },
      close,
    }),
  }))
  Object.assign(window, { showSaveFilePicker: picker })
  return { picker, written, close }
}

/** Click the download button of the run and return the suggested name and the ZIP's files */
async function saveZip() {
  const { picker, written } = installSavePicker()
  download()
  await sees(/^Saved .*\.zip$/)
  const zip = await JSZip.loadAsync(written[0] as Blob)
  const files: Record<string, string> = {}
  for (const entry of Object.values(zip.files)) {
    if (!entry.dir) files[entry.name] = await entry.async('string')
  }
  return { name: picker.mock.calls[0][0].suggestedName, types: picker.mock.calls[0][0].types, files }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  localStorage.clear()
  sessionStorage.clear()
  calls = []
  jobs = {}
  submits = {}
  linkDownloads = []
  objectUrlBlobs = []
  installFetch()
  push.mockClear()
  takeFiles('pdf')
  takeForMerge()
  // jsdom has no IndexedDB, so the run can't be saved, and says so
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  URL.createObjectURL = vi.fn((blob: Blob) => {
    objectUrlBlobs.push(blob)
    return `blob:test-${objectUrlBlobs.length}`
  }) as typeof URL.createObjectURL
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    linkDownloads.push({ name: this.download, href: this.href })
  })
})

afterEach(async () => {
  cleanup()
  // The run outlives the page. Let what it aborts settle while fetch is still faked.
  conversionRun.clear()
  await tick()
  delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PDF to Markdown page: settings', () => {
  it('starts with one button, and shows the options in free mode with the first file', () => {
    renderPage()

    expect(screen.getByRole('heading', { level: 1, name: 'PDF to Markdown' })).toBeInTheDocument()
    expect(screen.getByText('Tables, formulas and images included.')).toBeInTheDocument()
    expect(button('Select PDF files')).toBeInTheDocument()
    expect(selection()).toBeUndefined()
    expect(queryButton('Clear')).not.toBeInTheDocument()
    expect(queryButton(CONVERT)).not.toBeInTheDocument()

    pickFiles(pdf('a.pdf'))
    expect(screen.getByRole('heading', { level: 1, name: 'PDF to Markdown' })).toBeInTheDocument()
    expect(freeButton()).toBeChecked()
    expect(paidButton()).not.toBeChecked()
    expect(screen.getByText('Most PDFs in under a minute, no key.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Datalab API key')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()

    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked()
    // Neither converter supports it
    expect(screen.queryByRole('checkbox', { name: /^Format lines/ })).not.toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')).toHaveLength(4)
    expect(pageRange()).toHaveValue('')
    expect(between()).toHaveValue('none')
    expect(screen.queryByRole('checkbox', { name: /^Recheck equations/ })).not.toBeInTheDocument()
    expect(llm()).toBeEnabled()
    expect(descriptions()).toBeDisabled()
    expect(screen.getByText('Needs Improve with Gemini.')).toBeInTheDocument()
    expect(convertButton()).toBeEnabled()

    // The Gemini settings come with the box that needs them
    fireEvent.click(llm())
    expect(screen.getAllByRole('checkbox')).toHaveLength(5)
    expect(math()).not.toBeChecked()
    expect(geminiInput()).toHaveValue('')
    expect(geminiInput()).toHaveAttribute('type', 'password')
    expect(screen.getByRole('link', { name: 'Get a free key from Google (opens in new tab)' })).toHaveAttribute(
      'href',
      'https://aistudio.google.com/app/apikey'
    )
  })

  it('switches between free and paid mode and remembers the choice', () => {
    const view = renderOptions()

    fireEvent.click(paidButton())
    expect(paidButton()).toBeChecked()
    expect(freeButton()).not.toBeChecked()
    expect(screen.getByText('Seconds per PDF, with your Datalab key.')).toBeInTheDocument()
    expect(markerInput()).toHaveAttribute('type', 'password')
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Get a key from Datalab (opens in new tab)' })).toHaveAttribute(
      'href',
      'https://www.datalab.to/app/keys'
    )
    expect(screen.queryByRole('checkbox', { name: /^Recheck equations/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /^Improve with Gemini/ })).not.toBeInTheDocument()
    expect(descriptions()).toBeEnabled()
    expect(localStorage.getItem('markerMode')).toBe('paid')

    view.unmount()
    renderOptions()
    expect(paidButton()).toBeChecked()

    fireEvent.click(freeButton())
    expect(localStorage.getItem('markerMode')).toBe('free')
  })

  it.each([
    ['local', 'free'],
    ['cloud', 'paid'],
    ['nonsense', 'free'],
  ])('reads the saved mode "%s" as %s', (saved, expected) => {
    localStorage.setItem('markerMode', saved)
    renderOptions()
    expect(expected === 'free' ? freeButton() : paidButton()).toBeChecked()
    expect(localStorage.getItem('markerMode')).toBe(expected)
  })

  it('remembers both API keys', () => {
    const view = renderOptions()
    fireEvent.click(llm())
    type(geminiInput(), GEMINI_KEY)
    fireEvent.click(paidButton())
    type(markerInput(), MARKER_KEY)
    expect(localStorage.getItem('geminiApiKey')).toBe(GEMINI_KEY)
    expect(localStorage.getItem('markerApiKey')).toBe(MARKER_KEY)

    view.unmount()
    renderOptions()
    expect(markerInput()).toHaveValue(MARKER_KEY)
    fireEvent.click(freeButton())
    expect(geminiInput()).toHaveValue(GEMINI_KEY)
  })

  it('needs a non-blank Marker key before Convert is enabled in paid mode', () => {
    localStorage.setItem('markerMode', 'paid')
    renderPage()
    pickFiles(pdf('a.pdf'))
    expect(convertButton()).toBeDisabled()
    type(markerInput(), '   ')
    expect(convertButton()).toBeDisabled()
    type(markerInput(), 'x')
    expect(convertButton()).toBeEnabled()
  })

  it('needs no key in free mode', () => {
    renderPage()
    pickFiles(pdf('a.pdf'))
    expect(convertButton()).toBeEnabled()
  })

  it('saves every option checkbox', () => {
    const view = renderOptions()

    setBetween('separators_only')
    expect(storedOptions()).toEqual({ ...DEFAULT_OPTIONS, paginate: true, pageFormat: 'separators_only' })
    setBetween('with_numbers')
    fireEvent.click(llm())
    type(geminiInput(), GEMINI_KEY)
    fireEvent.click(math())
    fireEvent.click(descriptions())
    fireEvent.click(checkbox(/^Keep headers and footers/))
    fireEvent.click(checkbox(/^Leave out images/))
    for (const box of screen.getAllByRole('checkbox')) expect(box).toBeChecked()
    expect(storedOptions()).toEqual({
      ...DEFAULT_OPTIONS,
      paginate: true,
      pageFormat: 'with_numbers',
      redo_inline_math: true,
      use_llm: true,
      describe_images: true,
      keep_headers_footers: true,
      disable_image_extraction: true,
    })

    view.unmount()
    renderOptions()
    expect(between()).toHaveValue('with_numbers')
    expect(screen.getAllByRole('checkbox')).toHaveLength(5)
    for (const box of screen.getAllByRole('checkbox')) {
      expect(box).toBeChecked()
      expect(box).toBeEnabled()
    }

    setBetween('separators_only')
    fireEvent.click(math())
    fireEvent.click(descriptions())
    expect(storedOptions()).toMatchObject({
      pageFormat: 'separators_only',
      redo_inline_math: false,
      describe_images: false,
    })
  })

  it('keeps the page number choice while separators are off and restores it', () => {
    renderOptions()
    setBetween('with_numbers')
    expect(screen.getByRole('option', { name: 'A line and the page number', selected: true })).toBeInTheDocument()

    setBetween('none')
    expect(between()).toHaveValue('none')
    expect(storedOptions()).toMatchObject({ paginate: false, pageFormat: 'none' })

    // Separators and numbers are one choice now, so picking it again brings both back
    setBetween('with_numbers')
    expect(storedOptions()).toMatchObject({ paginate: true, pageFormat: 'with_numbers' })
  })

  it('keeps the image description choice while Gemini is off', () => {
    renderOptions()
    fireEvent.click(llm())
    type(geminiInput(), GEMINI_KEY)
    expect(screen.getByText(/each image. 1 Gemini request each/, { selector: 'label span span' })).toBeInTheDocument()
    fireEvent.click(descriptions())

    fireEvent.click(llm())
    // Shown unticked while it can't be used, and kept for later
    expect(descriptions()).not.toBeChecked()
    expect(descriptions()).toBeDisabled()
    expect(storedOptions()).toMatchObject({ use_llm: false, describe_images: true })

    fireEvent.click(llm())
    expect(descriptions()).toBeChecked()
    expect(descriptions()).toBeEnabled()
    expect(storedOptions()).toMatchObject({ use_llm: true, describe_images: true })
  })

  it('only allows LLM in free mode with a plausible Gemini key', () => {
    renderPage()
    pickFiles(pdf('a.pdf'))
    fireEvent.click(llm())
    const needsKey = 'Enter your Gemini API key, or turn off Improve with Gemini.'
    for (const bad of ['a'.repeat(19), 'has spaces in the middle of it', `${'a'.repeat(20)}!`]) {
      type(geminiInput(), bad)
      expect(convertButton()).toBeDisabled()
      expect(convertButton()).toHaveAccessibleDescription(needsKey)
    }
    type(geminiInput(), `  ${'a'.repeat(20)}  `)
    expect(convertButton()).toBeEnabled()
    expect(screen.queryByText(needsKey)).not.toBeInTheDocument()
    expect(screen.getByText(/Google sees those parts/)).toBeInTheDocument()

    fireEvent.click(descriptions())
    type(geminiInput(), '')
    expect(llm()).toBeChecked()
    expect(convertButton()).toBeDisabled()
    // The saved choice survives, so it comes back with the key
    expect(storedOptions()).toMatchObject({ use_llm: true, describe_images: true })

    type(geminiInput(), GEMINI_KEY)
    expect(convertButton()).toBeEnabled()
    expect(llm()).toBeChecked()
    expect(descriptions()).toBeChecked()
    expect(descriptions()).toBeEnabled()
  })

  it('loads saved options, filling in missing fields with defaults', () => {
    localStorage.setItem('markerOptions', JSON.stringify({ paginate: true, pageFormat: 'with_numbers' }))
    renderOptions()
    expect(between()).toHaveValue('with_numbers')
    expect(storedOptions()).toEqual({ ...DEFAULT_OPTIONS, paginate: true, pageFormat: 'with_numbers' })
  })
})

describe('PDF to Markdown page: options from before and page ranges', () => {
  it('reads the old meaning of disable_image_extraction and drops removed options', () => {
    localStorage.setItem(
      'markerOptions',
      JSON.stringify({ use_llm: true, disable_image_extraction: true, langs: 'English', format_lines: true })
    )
    renderOptions()
    expect(storedOptions()).toEqual({
      ...DEFAULT_OPTIONS,
      use_llm: true,
      describe_images: true,
    })
  })

  it('forgets the page range and unknown modes between visits', () => {
    localStorage.setItem(
      'markerOptions',
      JSON.stringify({ ...DEFAULT_OPTIONS, page_range: '2-3', datalab_mode: 'turbo' })
    )
    renderOptions()
    expect(pageRange()).toHaveValue('')
    expect(storedOptions()).toEqual(DEFAULT_OPTIONS)
  })

  it('does not convert with an invalid page range', async () => {
    renderPage()
    pickFiles(pdf('a.pdf'))
    type(pageRange(), '5-1')
    expect(pageRange()).toHaveAttribute('aria-invalid', 'true')
    expect(pageRange()).toHaveAccessibleDescription(/The range 5-1 is backwards\./)
    expect(convertButton()).toBeDisabled()

    type(pageRange(), '1-5, 8')
    expect(pageRange()).toHaveAttribute('aria-invalid', 'false')
    convert()
    await shows('1 PDF converted')
    expect(optionsOf(submitsTo('/api/marker/local')[0])).toEqual({ ...DEFAULT_OPTIONS, page_range: '1-5, 8' })
  })
})

describe('PDF to Markdown page: returning visitor', () => {
  const saved = {
    markerMode: 'paid',
    markerApiKey: MARKER_KEY,
    geminiApiKey: GEMINI_KEY,
    markerOptions: JSON.stringify({
      ...DEFAULT_OPTIONS,
      paginate: true,
      pageFormat: 'with_numbers',
      use_llm: true,
      describe_images: true,
    }),
  }
  const save = () => {
    for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value)
  }
  const expectSaved = () => {
    pickFiles(pdf('options.pdf'))
    expect(paidButton()).toBeChecked()
    expect(markerInput()).toHaveValue(MARKER_KEY)
    expect(between()).toHaveValue('with_numbers')
    expect(descriptions()).toBeChecked()
    for (const [key, value] of Object.entries(saved)) expect(localStorage.getItem(key)).toBe(value)
    fireEvent.click(freeButton())
    expect(geminiInput()).toHaveValue(GEMINI_KEY)
    for (const box of [llm(), descriptions()]) expect(box).toBeChecked()
  }

  it('shows everything that was saved and leaves it as it was', () => {
    save()
    renderPage()
    expectSaved()
  })

  it('hydrates the server render, then shows what was saved', () => {
    const page = (
      <LogProvider>
        <PdfToMarkdownPage />
      </LogProvider>
    )
    // The server has no saved settings
    const container = document.body.appendChild(document.createElement('div'))
    container.innerHTML = renderToString(page)
    save()
    const consoleError = vi.spyOn(console, 'error')
    const onRecoverableError = vi.fn()

    let root!: ReturnType<typeof hydrateRoot>
    act(() => {
      root = hydrateRoot(container, page, { onRecoverableError })
    })

    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleError).not.toHaveBeenCalled()
    expectSaved()
    act(() => root.unmount())
    container.remove()
  })
})

describe('PDF to Markdown page: choosing files', () => {
  it('accumulates several picks, skips repeats, and clears them all', () => {
    renderPage()
    const a = pdf('a.pdf')
    pickFiles(a)
    expect(selection()).toBe('1 PDF')
    pickFiles(a, pdf('B.PDF', { type: '' }), pdf('notes.txt', { type: 'text/plain' }))
    expect(selection()).toBe('2 PDFs')
    expect(screen.getByText('Skipped 1 file already selected.')).toBeInTheDocument()

    click('Clear')
    expect(selection()).toBeUndefined()
    expect(queryButton(CONVERT)).not.toBeInTheDocument()
  })

  it('removes one selected file and keeps the others', () => {
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('b.pdf'))

    click('Remove a.pdf')
    expect(selection()).toBe('1 PDF')
    const list = screen.getByRole('list', { name: 'Files to convert' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(within(list).getByTitle('b.pdf')).toBeInTheDocument()

    click('Remove b.pdf')
    expect(selection()).toBeUndefined()
    expect(button('Select PDF files')).toBeInTheDocument()
    expect(queryButton(CONVERT)).not.toBeInTheDocument()
  })

  describe('the order of the files', () => {
    const listed = (list: string) =>
      within(screen.getByRole('list', { name: list })).getAllByRole('listitem').map(item => within(item).getByTitle(/\.pdf$/).textContent)
    const chosen = () => listed('Files to convert')
    /** Not the copy that is under the pointer during a drag */
    const card = (name: string) =>
      within(screen.getByRole('list', { name: 'Files to convert' })).getByTitle(name).closest('li')!
    const REORDER = { dataTransfer: { types: ['application/x-file-reorder'], setData: vi.fn(), setDragImage: vi.fn() } }

    it('changes with the arrow buttons, and the run keeps it', async () => {
      renderPage()
      pickFiles(pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf'))
      click(/^Move c.pdf earlier/)
      click(/^Move a.pdf later/)
      expect(chosen()).toEqual(['c.pdf', 'a.pdf', 'b.pdf'])
      expect(screen.getByText('a.pdf is now 2 of 3')).toBeInTheDocument()

      convert()
      await until(() => expect(listed('Conversions')).toEqual(['c.pdf', 'a.pdf', 'b.pdf']))
    })

    it('changes with a drag, which needs a drop to count', () => {
      renderPage()
      pickFiles(pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf'))
      fireEvent.dragStart(card('a.pdf'), REORDER)
      fireEvent.dragOver(card('c.pdf'), REORDER)
      expect(chosen()).toEqual(['b.pdf', 'c.pdf', 'a.pdf'])
      fireEvent.dragEnd(card('a.pdf'), REORDER)
      expect(chosen()).toEqual(['a.pdf', 'b.pdf', 'c.pdf'])

      fireEvent.dragStart(card('a.pdf'), REORDER)
      fireEvent.dragOver(card('c.pdf'), REORDER)
      fireEvent.drop(document.body, REORDER)
      fireEvent.dragEnd(card('a.pdf'), REORDER)
      expect(chosen()).toEqual(['b.pdf', 'c.pdf', 'a.pdf'])
    })

    it('cannot change with one file', () => {
      renderPage()
      pickFiles(pdf('a.pdf'))
      expect(queryButton(/^Move/)).not.toBeInTheDocument()
      expect(card('a.pdf')).not.toHaveAttribute('draggable')
    })
  })

  it('reports a pick with no PDF and keeps the earlier files', () => {
    renderPage()
    pickFiles(pdf('a.pdf'))
    pickFiles(pdf('notes.txt', { type: 'text/plain' }))
    expect(screen.getByText('No PDFs or pictures found in selection.')).toBeInTheDocument()
    expect(selection()).toBe('1 PDF')

    pickFiles(pdf('b.pdf'))
    expect(screen.queryByText('No PDFs or pictures found in selection.')).not.toBeInTheDocument()
  })

  it('skips files over 200 MB with a message', () => {
    renderPage()
    pickFiles(pdf('big.pdf', { size: 200 * MB + 1 }))
    expect(screen.getByText('Skipped a file over 200 MB: "big.pdf" (200.00MB).')).toBeInTheDocument()
    expect(selection()).toBeUndefined()

    pickFiles(
      pdf('ok.pdf', { size: 200 * MB }),
      pdf('x.pdf', { size: 300 * MB }),
      pdf('y.pdf', { size: 250 * MB })
    )
    expect(
      screen.getByText('Skipped files over 200 MB: "x.pdf" (300.00MB), "y.pdf" (250.00MB).')
    ).toBeInTheDocument()
    expect(selection()).toBe('1 PDF')
  })

  it('names empty files and keeps the others', () => {
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('blank.pdf', { size: 0 }))
    expect(screen.getByText('Skipped an empty file: "blank.pdf".')).toBeInTheDocument()
    expect(selection()).toBe('1 PDF')
  })

  it('takes only the top level of a picked folder and shows its name', () => {
    renderPage()
    pickFolder(
      pdf('a.pdf', { path: 'papers/a.pdf' }),
      pdf('b.pdf', { path: 'papers/b.pdf' }),
      pdf('c.pdf', { path: 'papers/old/c.pdf' })
    )
    expect(selection()).toBe('2 PDFs from "papers"')
    expect(screen.getByText('1 file in subfolders was left out.')).toBeInTheDocument()

    // A second source drops the folder name
    pickFiles(pdf('d.pdf'))
    expect(selection()).toBe('3 PDFs')
  })

  it('does not name a folder added after other files', () => {
    renderPage()
    pickFiles(pdf('d.pdf'))
    pickFolder(pdf('a.pdf', { path: 'papers/a.pdf' }))
    expect(selection()).toBe('2 PDFs')
  })

  it('reports a folder whose PDFs are all in subfolders', () => {
    renderPage()
    pickFolder(pdf('c.pdf', { path: 'papers/old/c.pdf' }))
    expect(
      screen.getByText('No PDFs or pictures found in selection. 1 file in subfolders was left out.')
    ).toBeInTheDocument()
  })

  it('accepts files dropped anywhere on the page, behind an overlay', () => {
    renderPage()
    fireEvent.dragEnter(document.body, dragging())
    expect(screen.getByRole('status', { name: 'Drop zone active' })).toBeInTheDocument()
    fireEvent.dragLeave(document.body)
    expect(screen.queryByRole('status', { name: 'Drop zone active' })).not.toBeInTheDocument()

    fireEvent.dragEnter(document.body, dragging())
    fireEvent.drop(document.body, dragging([pdf('a.pdf'), pdf('b.pdf')]))
    expect(screen.queryByRole('status', { name: 'Drop zone active' })).not.toBeInTheDocument()
    expect(selection()).toBe('2 PDFs')
  })

  it('adds files dropped on the big button once and closes the overlay', () => {
    renderPage()
    const box = button('Select PDF files')
    fireEvent.dragEnter(box, dragging())
    fireEvent.drop(box, dragging([pdf('a.pdf')]))
    expect(selection()).toBe('1 PDF')
    expect(screen.queryByRole('status', { name: 'Drop zone active' })).not.toBeInTheDocument()
  })

  it('takes the PDFs of a dropped folder and shows its name', async () => {
    renderPage()
    const file = (name: string) => ({
      name,
      isFile: true,
      file: (ok: (f: File) => void) => ok(pdf(name)),
    })
    const batches = [[file('b.pdf'), file('a.pdf'), file('notes.txt')]]
    const folder = {
      name: 'papers',
      isDirectory: true,
      createReader: () => ({ readEntries: (ok: (batch: unknown[]) => void) => ok(batches.shift() ?? []) }),
    }

    fireEvent.drop(document.body, dragging([], [{ webkitGetAsEntry: () => folder }]))
    await until(() => expect(selection()).toBe('2 PDFs from "papers"'))
  })

  it('leaves drags without files alone, and closes the overlay when a drag goes quiet', async () => {
    renderPage()
    const overlay = () => screen.queryByRole('status', { name: 'Drop zone active' })
    expect(fireEvent.dragOver(document.body, { dataTransfer: { types: ['text/plain'] } })).toBe(true)
    expect(overlay()).not.toBeInTheDocument()

    fireEvent.dragEnter(document.body, dragging())
    // Moving to another element is not leaving the page
    fireEvent(document.body, new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body }))
    expect(overlay()).toBeInTheDocument()
    await tick(1000)
    expect(overlay()).not.toBeInTheDocument()
  })

  it('takes a file dropped during a conversion and adds it to the run', async () => {
    let finished = false
    jobs['a.pdf'] = () => (finished ? done('A') : processing())
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await converting()

    // fireEvent returns false when the default action was prevented
    expect(fireEvent.dragOver(document.body, dragging())).toBe(false)
    expect(fireEvent.drop(document.body, dragging([pdf('late.pdf')]))).toBe(false)
    expect(selection()).toBe('1 PDF')
    expect(headline()).toBe('Converting 1 PDF')

    click('Add to this conversion')
    expect(selection()).toBeUndefined()
    expect(row('late.pdf')).toBeInTheDocument()
    finished = true
    await shows('2 PDFs converted')
    expect((await saveZip()).files).toEqual({ 'a.md': 'A', 'late.md': '# late.pdf' })
  })
})

describe('PDF to Markdown page: files from another page', () => {
  it('selects the handed over files on arrival, once', async () => {
    handOffFiles('pdf', [pdf('a.pdf'), pdf('b.pdf')])
    const view = renderPage()
    await until(() => expect(selection()).toBe('2 PDFs'))

    view.unmount()
    renderPage()
    await tick()
    expect(selection()).toBeUndefined()
  })

  it('keeps files handed over while a run is going', async () => {
    jobs['a.pdf'] = processing
    const view = renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await converting()
    view.unmount()

    handOffFiles('pdf', [pdf('late.pdf')])
    renderPage()
    await tick()
    expect(selection()).toBe('1 PDF')
  })
})

describe('PDF to Markdown page: single file, free mode', () => {
  it('sends the file, shows progress, folds the settings away and saves through the save dialog', async () => {
    let finished = false
    jobs['report.pdf'] = () => (finished ? done('  # Title\n\n\n\nBody  \n') : processing())
    renderPage()
    pickFiles(pdf('report.pdf'))
    convert()

    expect(headline()).toBe('Converting 1 PDF')
    // The selection has moved into the list of the run
    expect(selection()).toBeUndefined()
    expect(row('report.pdf')).toHaveTextContent('Uploading')
    expect(queryButton('Add to this conversion')).not.toBeInTheDocument()
    expect(button('Stop')).toBeEnabled()
    // The settings are folded away, for new files and retries only
    expect(screen.getByText('Settings for new files and retries').closest('details')).not.toHaveAttribute('open')

    // Files can still be picked and dropped, to be added to the run
    pickFiles(pdf('late.pdf'))
    expect(button('Add to this conversion')).toBeEnabled()
    click('Clear')
    expect(queryButton('Add to this conversion')).not.toBeInTheDocument()
    fireEvent.dragEnter(document.body, dragging())
    expect(screen.getByRole('status', { name: 'Drop zone active' })).toBeInTheDocument()
    fireEvent.dragLeave(document.body)

    await converting('report.pdf')
    finished = true
    await shows('1 PDF converted')

    const [submit] = submitsTo('/api/marker/local')
    expect(submitsTo('/api/marker/local')).toHaveLength(1)
    expect([...formOf(submit).keys()]).toEqual(['file', 'options'])
    expect((formOf(submit).get('file') as File).name).toBe('report.pdf')
    expect(optionsOf(submit)).toEqual(DEFAULT_OPTIONS)
    expect(calls.some(c => c.url === `${MODAL}/status/0` && c.method === 'GET')).toBe(true)

    expect(row('report.pdf')).toHaveTextContent('Done')
    expect(queryButton(CONVERT)).not.toBeInTheDocument()
    expect(queryButton('Stop')).not.toBeInTheDocument()

    const { picker, written, close } = installSavePicker()
    download()
    await sees('Saved report.md')
    expect(picker).toHaveBeenCalledWith({
      suggestedName: 'report.md',
      types: [{ description: 'Markdown files', accept: { 'text/markdown': ['.md'] } }],
    })
    expect(written).toEqual(['# Title\n\nBody'])
    expect(close).toHaveBeenCalledTimes(1)
    expect(linkDownloads).toEqual([])
    expect(downloadButton()).toBeEnabled()

    // The result stays while new files are picked, until it is cleared
    pickFiles(pdf('next.pdf'))
    expect(downloadButton()).toBeEnabled()
    expect(convertButton()).toBeEnabled()
    click('Clear results')
    expect(queryButton(DOWNLOAD)).not.toBeInTheDocument()
    expect(screen.queryByText('Saved report.md')).not.toBeInTheDocument()
    expect(selection()).toBe('1 PDF')
  })

  it('downloads through a link when there is no save dialog', async () => {
    renderPage()
    pickFiles(pdf('my.report.v2.pdf'))
    convert()
    await shows('1 PDF converted')

    download()
    await sees('Download started: my.report.v2.md')
    expect(linkDownloads).toEqual([{ name: 'my.report.v2.md', href: 'blob:test-1' }])
    expect(objectUrlBlobs[0].type).toBe('text/markdown')
    expect(await readText(objectUrlBlobs[0])).toBe('# my.report.v2.pdf')
  })

  it('says nothing when the save dialog is closed', async () => {
    const picker = vi.fn().mockRejectedValue(new DOMException('closed', 'AbortError'))
    Object.assign(window, { showSaveFilePicker: picker })
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await shows('1 PDF converted')

    download()
    await tick()
    expect(picker).toHaveBeenCalled()
    expect(screen.queryByText(/download/i, { selector: 'p' })).not.toBeInTheDocument()
    expect(screen.queryByText(/^Saved /)).not.toBeInTheDocument()
    expect(downloadButton()).toBeEnabled()
  })

  it('downloads through a link when the save dialog is refused', async () => {
    const picker = vi.fn().mockRejectedValue(new DOMException('not allowed', 'NotAllowedError'))
    Object.assign(window, { showSaveFilePicker: picker })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await shows('1 PDF converted')

    download()
    await sees('Download started: a.md')
    expect(linkDownloads.map(d => d.name)).toEqual(['a.md'])
  })

  it('sends the Gemini key and LLM options when LLM is on', async () => {
    renderPage()
    pickFiles(pdf('a.pdf'))
    fireEvent.click(llm())
    type(geminiInput(), GEMINI_KEY)
    fireEvent.click(descriptions())
    convert()
    await shows('1 PDF converted')

    const [submit] = submitsTo('/api/marker/local')
    expect(formOf(submit).get('geminiApiKey')).toBe(GEMINI_KEY)
    expect(optionsOf(submit)).toEqual({ ...DEFAULT_OPTIONS, use_llm: true, describe_images: true })
  })

  it('explains the Gemini options only with LLM on', () => {
    renderOptions()
    expect(screen.queryByText(/own line. 1 Gemini request each/)).not.toBeInTheDocument()
    fireEvent.click(llm())
    expect(screen.getByText(/own line. 1 Gemini request each/)).toBeInTheDocument()
    // Only the choice of converter
    expect(screen.getAllByRole('radio')).toHaveLength(2)
  })

  it('drops saved options that no longer exist', () => {
    localStorage.setItem('markerOptions', JSON.stringify({ ...DEFAULT_OPTIONS, gemini_model: 'gemini-helium' }))
    renderPage()
    expect(storedOptions()).toEqual(DEFAULT_OPTIONS)
  })

  it('says when the result is only partly improved', async () => {
    jobs['a.pdf'] = () => ({ ...done('A'), warning: 'Skipped 1 of 2' })
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await shows('1 PDF converted')
    expect(row('a.pdf')).toHaveTextContent('Skipped 1 of 2')
    click('Clear results')
    click('Clear 1 unsaved result?')
    expect(screen.queryByText('Skipped 1 of 2')).not.toBeInTheDocument()
  })

  it('converts without LLM when the saved LLM choice has no key', async () => {
    localStorage.setItem(
      'markerOptions',
      JSON.stringify({ ...DEFAULT_OPTIONS, use_llm: true, describe_images: true, redo_inline_math: true })
    )
    localStorage.setItem('geminiApiKey', 'short')
    renderPage()
    pickFiles(pdf('a.pdf'))

    // Ticked without a key: nothing is sent until one is entered or the box is unticked
    expect(llm()).toBeChecked()
    expect(convertButton()).toBeDisabled()
    expect(convertButton()).toHaveAccessibleDescription(
      'Enter your Gemini API key, or turn off Improve with Gemini.'
    )
    convert()
    await tick()
    expect(calls).toHaveLength(0)

    fireEvent.click(llm())
    convert()
    await shows('1 PDF converted')

    const [submit] = submitsTo('/api/marker/local')
    expect(formOf(submit).get('geminiApiKey')).toBeNull()
    expect(optionsOf(submit)).toEqual(DEFAULT_OPTIONS)
  })

  it('keeps both API keys out of the diagnostic log', async () => {
    renderPage()
    pickFiles(pdf('a.pdf'))
    fireEvent.click(llm())
    type(geminiInput(), GEMINI_KEY)
    convert()
    await shows('1 PDF converted')
    fireEvent.click(paidButton())
    type(markerInput(), MARKER_KEY)
    pickFiles(pdf('b.pdf'))
    convert()
    // The first result was not saved, so it is still listed
    await shows('2 PDFs converted')
    await tick(2000)

    const logs = sessionStorage.getItem('diagnosticLogs')!
    expect(logs).toContain('Starting conversion')
    expect(logs).not.toContain(GEMINI_KEY)
    expect(logs).not.toContain(MARKER_KEY)
  })

  it.each([
    ['without page separators', [], 'One\n\nTwo'],
    ['with separators', ['separators_only'], 'One\n\n---\n\nTwo'],
    ['with page numbers', ['with_numbers'], 'One\n\nPage: 1\n\n---\n\nTwo\n\nPage: 2'],
  ])('cleans page markers %s', async (_label, choices, expected) => {
    jobs['a.pdf'] = () => done(PAGED)
    const { written } = installSavePicker()
    renderPage()
    pickFiles(pdf('a.pdf'))
    choices.forEach(setBetween)
    convert()
    await shows('1 PDF converted')
    download()
    await sees('Saved a.md')
    expect(written).toEqual([expected])
  })

  it('packages a result with images as a ZIP with rewritten links', async () => {
    jobs['report.pdf'] = () =>
      done('# R\n\n![](pic.jpeg)\n\n<img src="pic.jpeg">', { 'pic.jpeg': btoa('image-bytes') })
    renderPage()
    pickFiles(pdf('report.pdf'))
    convert()
    await shows('1 PDF converted')

    const zip = await saveZip()
    expect(zip.name).toBe('report.zip')
    expect(zip.types).toEqual([{ description: 'ZIP files', accept: { 'application/zip': ['.zip'] } }])
    expect(zip.files).toEqual({
      'report.md': '# R\n\n![](report_images/pic.jpeg)\n\n<img src="report_images/pic.jpeg">',
      'report_images/pic.jpeg': 'image-bytes',
    })

    // The file's own button gives the ZIP too, never bare Markdown
    const { picker } = installSavePicker()
    click('Download report.md')
    await until(() => expect(picker).toHaveBeenCalled())
    expect(picker.mock.calls[0][0].suggestedName).toBe('report.zip')
  })

  it('encodes spaces in image links when the file name has spaces', async () => {
    jobs['my report.pdf'] = () => done('![](pic.jpeg)', { 'pic.jpeg': btoa('x') })
    renderPage()
    pickFiles(pdf('my report.pdf'))
    convert()
    await shows('1 PDF converted')

    download()
    await sees('Download started: my report.zip')
    expect(linkDownloads[0].name).toBe('my report.zip')
    const zip = await JSZip.loadAsync(objectUrlBlobs[0])
    expect(await zip.file('my report.md')!.async('string')).toBe('![](my%20report_images/pic.jpeg)')
  })

  it.each([
    [jobError('Unexpected error: it broke'), 'it broke', 2],
    [
      jobError('Failed to load document (PDFium: Incorrect password error).'),
      'This PDF is password-protected. Remove the password and try again.',
      1,
    ],
    [
      jobError('Failed to load document (PDFium: Data format error).'),
      'This PDF is damaged or is not a valid PDF file.',
      1,
    ],
    [done(''), BLANK_PDF, 1],
  ])('shows why a job failed (%#)', async (reply, message, attempts) => {
    jobs['a.pdf'] = () => reply
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await shows('Nothing was converted')

    expect(row('a.pdf')).toHaveTextContent(message)
    // A job that may work the next time is tried once more, a bad file is not
    expect(submitsTo('/api/marker/local')).toHaveLength(attempts)
    expect(queryButton('Try a.pdf again') !== null).toBe(attempts > 1)
    expect(queryButton('Stop')).not.toBeInTheDocument()
    expect(queryButton(/^Download/)).not.toBeInTheDocument()
  })

  it('does not upload a file that is not a PDF', async () => {
    renderPage()
    pickFiles(new File(['hello'], 'fake.pdf', { type: 'application/pdf' }))
    convert()
    await shows('Nothing was converted')
    expect(row('fake.pdf')).toHaveTextContent('This PDF is damaged or is not a valid PDF file.')
    expect(calls).toHaveLength(0)
  })

  it('shows a rejected submission and clears the message on retry', async () => {
    submits['a.pdf'] = () => json({ success: false, error: 'Bad request' }, 400)
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await shows('Nothing was converted')
    expect(row('a.pdf')).toHaveTextContent('Bad request')
    expect(submitsTo('/api/marker/local')).toHaveLength(1)

    delete submits['a.pdf']
    click('Try a.pdf again')
    expect(screen.queryByText(/Bad request/)).not.toBeInTheDocument()
    await shows('1 PDF converted')
  })

  it('rides out a failed status check', async () => {
    let checks = 0
    jobs['a.pdf'] = () => (++checks === 1 ? json({ error: 'blip' }, 500) : done('ok'))
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await shows('1 PDF converted')
    expect(checks).toBe(2)
  })

  it('gives up only after minutes of failed status checks, and looks for the same job on retry', async () => {
    let checks = 0
    let down = true
    jobs['a.pdf'] = () => {
      checks++
      return down ? json({ error: 'down' }, 500) : done('ok')
    }
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    for (let i = 0; i < 24; i++) await tick(5000)
    expect(headline()).toBe('Converting 1 PDF')
    for (let i = 0; i < 36; i++) await tick(5000)
    expect(headline()).toBe('Nothing was converted')
    expect(row('a.pdf')).toHaveTextContent(
      'Polling failed: 500 - down The conversion may still be running: retry to look for the result.'
    )
    expect(checks).toBeGreaterThanOrEqual(6)

    down = false
    click('Try a.pdf again')
    await shows('1 PDF converted')
    expect(submitsTo('/api/marker/local')).toHaveLength(1)
  })

  it('cancels a running job', async () => {
    jobs['a.pdf'] = processing
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await converting()

    click('Stop')
    expect(headline()).toBe('Stopping')
    await shows('Nothing was converted')

    expect(row('a.pdf')).toHaveTextContent('Stopped')
    expect(cancels().map(c => [c.method, c.url])).toEqual([['POST', `${MODAL}/cancel/0`]])
    expect(queryButton('Stop')).not.toBeInTheDocument()
    expect(button('Try a.pdf again')).toBeEnabled()

    click('Clear results')
    expect(runList()).not.toBeInTheDocument()
  })

  it('keeps the run going when the page is left, and shows it on return', async () => {
    let finished = false
    jobs['a.pdf'] = () => (finished ? done('A') : processing())
    const view = renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await converting()
    view.unmount()
    await tick(5000)
    expect(cancels()).toHaveLength(0)

    const second = renderPage()
    expect(headline()).toBe('Converting 1 PDF')
    expect(button('Stop')).toBeEnabled()
    second.unmount()

    finished = true
    await tick(10000)
    renderPage()
    expect(headline()).toBe('1 PDF converted')
    expect(submitsTo('/api/marker/local')).toHaveLength(1)
  })

  // Without IndexedDB (as here) results exist only in this page, so closing it loses them
  it('warns before unload only while converting, and cancels only when the page is hidden', async () => {
    jobs['a.pdf'] = processing
    renderPage()
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true })
      act(() => {
        window.dispatchEvent(event)
      })
      return event.defaultPrevented
    }

    expect(unload()).toBe(false)
    pickFiles(pdf('a.pdf'))
    expect(unload()).toBe(false)
    convert()
    await converting()

    expect(unload()).toBe(true)
    // The user may stay on the page, so the conversion goes on
    await tick(5000)
    expect(headline()).toBe('Converting 1 PDF')
    expect(cancels()).toHaveLength(0)

    act(() => {
      window.dispatchEvent(new Event('pagehide'))
    })
    await shows('Nothing was converted')
    expect(cancels()).toHaveLength(1)
    expect(unload()).toBe(false)
  })

  it('uploads a file over 4 MB straight to the converter with a token', async () => {
    renderPage()
    pickFiles(pdf('big.pdf', { size: 5 * MB }))
    convert()
    await shows('1 PDF converted')

    expect(submitsTo('/api/marker/local')).toHaveLength(0)
    expect(submitsTo('/api/marker/token')).toHaveLength(1)
    const [submit] = submitsTo(`${MODAL}/marker`)
    const fields = Object.fromEntries([...formOf(submit).entries()].filter(([key]) => key !== 'file'))
    expect((formOf(submit).get('file') as File).name).toBe('big.pdf')
    expect(fields).toEqual({
      output_format: 'markdown',
      paginate: 'false',
      keep_headers_footers: 'false',
      use_llm: 'false',
      disable_image_extraction: 'false',
      describe_images: 'false',
      redo_inline_math: 'false',
      token: 'upload-token',
    })
  })
})

describe('PDF to Markdown page: several files', () => {
  /** a.pdf, bad.pdf and c.pdf, of which bad.pdf is rejected until `fix` is called */
  async function oneFailedOfThree() {
    jobs['a.pdf'] = () => done('A')
    jobs['bad.pdf'] = () => done('Fixed')
    jobs['c.pdf'] = () => done('C')
    submits['bad.pdf'] = () => json({ success: false, error: 'Bad request' }, 400)
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('bad.pdf'), pdf('c.pdf'))
    convert()
    await shows('2 of 3 PDFs converted')
    return () => delete submits['bad.pdf']
  }
  const sent = () => submitsTo('/api/marker/local').map(c => (formOf(c).get('file') as File).name)

  it('delivers the files that worked, and retries only the failed one', async () => {
    const fix = await oneFailedOfThree()
    expect(row('bad.pdf')).toHaveTextContent('Not converted')
    expect((await saveZip()).files).toEqual({ 'a.md': 'A', 'c.md': 'C' })

    fix()
    const before = sent().length
    click('Try bad.pdf again')
    await shows('3 PDFs converted')
    expect(sent().slice(before)).toEqual(['bad.pdf'])
    expect((await saveZip()).files).toEqual({ 'a.md': 'A', 'bad.md': 'Fixed', 'c.md': 'C' })
  })

  it('downloads one file of a run', async () => {
    await oneFailedOfThree()
    const { written, picker } = installSavePicker()
    click('Download c.md')
    await sees('Saved c.md')
    expect(picker.mock.calls[0][0].suggestedName).toBe('c.md')
    expect(written).toEqual(['C'])
  })

  it('downloads all finished files while one still runs', async () => {
    jobs['c.pdf'] = processing
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf'))
    convert()
    await progress(2, 3)
    expect(queryButton('Merge them')).not.toBeInTheDocument()

    const zip = await saveZip()
    expect(zip.files).toEqual({ 'a.md': '# a.pdf', 'b.md': '# b.pdf' })
    await progress(2, 3)
  })

  it('opens one save dialog for two quick clicks', async () => {
    await oneFailedOfThree()
    const { picker } = installSavePicker()
    download()
    download()
    click('Download a.md')
    await sees(/^Saved converted_markdowns_.*\.zip$/)
    expect(picker).toHaveBeenCalledTimes(1)
  })

  it.each([
    [new Error('boom'), 'The download failed: boom'],
    [new DOMException('full', 'QuotaExceededError'), 'There is not enough disk space. Free up some space and try again.'],
    [new RangeError('Array buffer allocation failed'), 'The download is too large for browser memory. Download the files one by one.'],
  ])('leaves everything downloadable after a failed save (%#)', async (error, message) => {
    await oneFailedOfThree()
    const picker = vi.fn(async () => ({
      createWritable: async () => ({
        write: async () => {
          throw error
        },
        close: async () => {},
        abort: async () => {},
      }),
    }))
    Object.assign(window, { showSaveFilePicker: picker })
    download()
    await sees(message)
    expect(downloadButton()).toBeEnabled()
    expect(button('Download a.md')).toBeEnabled()
    expect((await saveZip()).files).toEqual({ 'a.md': 'A', 'c.md': 'C' })
    expect(screen.queryByText(message)).not.toBeInTheDocument()
  })

  it('asks once more before clearing results that were not saved', async () => {
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('b.pdf'))
    convert()
    await shows('2 PDFs converted')

    click('Clear results')
    expect(runList()).toBeInTheDocument()
    // Moving on takes the question back
    fireEvent.blur(button('Clear 2 unsaved results?'))
    click('Clear results')
    expect(runList()).toBeInTheDocument()
    click('Clear 2 unsaved results?')
    expect(runList()).not.toBeInTheDocument()
  })

  it('keeps results that were not saved when more files are converted, and drops saved ones', async () => {
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('b.pdf'))
    convert()
    await shows('2 PDFs converted')
    installSavePicker()
    click('Download a.md')
    await sees('Saved a.md')

    pickFiles(pdf('c.pdf'))
    convert()
    await shows('2 PDFs converted')
    expect(screen.queryByText('a.pdf')).not.toBeInTheDocument()
    expect((await saveZip()).files).toEqual({ 'b.md': '# b.pdf', 'c.md': '# c.pdf' })
  })

  it('hands the files with their images to the merge page', async () => {
    jobs['a.pdf'] = () => done('![](p.jpeg)', { 'p.jpeg': btoa('x') })
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('b.pdf'))
    convert()
    await shows('2 PDFs converted')

    click('Merge them')
    expect(push).toHaveBeenCalledWith('/merge-markdown')
    const files = takeForMerge()
    expect(files.map(({ name, content }) => [name, content])).toEqual([
      ['a.md', '![](a_images/p.jpeg)'],
      ['b.md', '# b.pdf'],
    ])
    expect(Object.keys(files[0].images!)).toEqual(['a_images/p.jpeg'])
  })

  it('shows the time of an hourly limit and goes on by itself', async () => {
    vi.setSystemTime(new Date(2026, 2, 4, 10, 0, 0))
    submits['a.pdf'] = () => json({ success: false, error: 'Hourly limit reached', retry_after: 3600 }, 429)
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('b.pdf'))
    convert()
    await sees(/^The hourly limit is reached/)
    const time = new Date(2026, 2, 4, 11, 0).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    expect(screen.getByText(/^The hourly limit is reached/)).toHaveTextContent(`The rest continues by itself at ${time}.`)
    expect(row('a.pdf')).toHaveTextContent('Waiting')

    delete submits['a.pdf']
    await tick(3500_000)
    // Both files were sent at once, and the refused one isn't sent again yet
    expect(submitsTo('/api/marker/local')).toHaveLength(2)
    await tick(110_000)
    await shows('2 PDFs converted')
    expect(screen.queryByText(/^The hourly limit is reached/)).not.toBeInTheDocument()
  })

  it('shows one notice for a rejected paid key, and works with a corrected one', async () => {
    localStorage.setItem('markerMode', 'paid')
    localStorage.setItem('markerApiKey', 'wrong-key')
    const files = ['a.pdf', 'b.pdf', 'c.pdf']
    for (const name of files) {
      submits[name] = form =>
        form.get('apiKey') === MARKER_KEY ? undefined : json({ success: false, error: 'Invalid API key' }, 401)
    }
    renderPage()
    pickFiles(...files.map(name => pdf(name)))
    convert()
    await shows('Nothing was converted')
    // The run's own notice, and its announcement
    const announced = () => screen.getAllByRole('status').filter(el => el.textContent!.includes('Invalid API key'))
    expect(announced()).toHaveLength(1)
    // The rows name it too; this is the notice over them
    const notices = () => screen.queryAllByText('Invalid API key', { selector: 'p:not([role])' }).filter(el => !el.closest('li'))
    expect(notices()).toHaveLength(1)
    expect(submitsTo('/api/marker')).toHaveLength(3)

    type(markerInput(), MARKER_KEY)
    click('Try 3 again')
    expect(announced()).toHaveLength(0)
    expect(notices()).toHaveLength(0)
    await shows('3 PDFs converted')
    expect(submitsTo('/api/marker').slice(3).map(c => formOf(c).get('apiKey'))).toEqual(Array(3).fill(MARKER_KEY))
  })
})

describe('PDF to Markdown page: paid mode', () => {
  beforeEach(() => {
    localStorage.setItem('markerMode', 'paid')
    localStorage.setItem('markerApiKey', MARKER_KEY)
  })

  it('converts one file with the Marker key', async () => {
    jobs['a.pdf'] = () => done('# Paid')
    const { written } = installSavePicker()
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    expect(headline()).toBe('Converting 1 PDF')
    await shows('1 PDF converted')

    const [submit] = submitsTo('/api/marker')
    expect([...formOf(submit).keys()]).toEqual(['file', 'apiKey', 'options'])
    expect(formOf(submit).get('apiKey')).toBe(MARKER_KEY)
    expect(optionsOf(submit)).toEqual(DEFAULT_OPTIONS)
    const status = calls.find(c => c.url.startsWith('/api/marker?'))!
    expect(status.url).toBe(`/api/marker?checkUrl=${encodeURIComponent('https://www.datalab.to/check/0')}`)
    expect(status.init.headers).toEqual({ 'x-api-key': MARKER_KEY })
    expect(submitsTo('/api/marker/local')).toHaveLength(0)

    download()
    await sees('Saved a.md')
    expect(written).toEqual(['# Paid'])
  })

  it('can describe images without Gemini, and offers the quality tiers', async () => {
    jobs['a.pdf'] = () => done('# Paid')
    renderPage()
    pickFiles(pdf('a.pdf'))
    fireEvent.click(descriptions())
    expect(quality('Balanced')).toBeChecked()
    fireEvent.click(quality('Accurate'))
    convert()
    await shows('1 PDF converted')
    expect(optionsOf(submitsTo('/api/marker')[0])).toEqual({
      ...DEFAULT_OPTIONS,
      describe_images: true,
      datalab_mode: 'accurate',
    })
  })

  it('shows job errors and rejected submissions', async () => {
    jobs['a.pdf'] = () => jobError('nope')
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await shows('Nothing was converted')
    expect(row('a.pdf')).toHaveTextContent('nope')

    submits['a.pdf'] = () => json({ success: false, error: 'No credit' }, 400)
    click('Try a.pdf again')
    await shows('Nothing was converted')
    expect(row('a.pdf')).toHaveTextContent('No credit')
  })

  it('cancels without telling any server to stop the job', async () => {
    jobs['a.pdf'] = processing
    renderPage()
    pickFiles(pdf('a.pdf'))
    convert()
    await converting()
    click('Stop')
    await shows('Nothing was converted')
    expect(cancels()).toHaveLength(0)
    expect(calls.filter(c => c.method === 'POST')).toHaveLength(1)
    expect(button('Try a.pdf again')).toBeEnabled()
  })

  it('shows progress when a batch file finishes almost at once', async () => {
    jobs['b.pdf'] = processing
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('b.pdf'))
    convert()
    // Hold the clock still until the first file is done, so it finishes "at once"
    for (let i = 0; i < 200; i++) await tick(0)
    expect(calls.filter(c => c.method === 'GET')).toHaveLength(2)
    await tick(5000)
    expect(calls.filter(c => c.method === 'GET').length).toBeGreaterThan(2)
    await progress(1, 2)
  })

  it('uploads a file over 4 MB to storage first', async () => {
    renderPage()
    pickFiles(pdf('big.pdf', { size: 5 * MB }))
    convert()
    await shows('1 PDF converted')

    const [prepare] = submitsTo('/api/marker/upload-url')
    expect(JSON.parse(prepare.init.body as string)).toEqual({ apiKey: MARKER_KEY, filename: 'big.pdf', size: 5 * MB })
    const put = calls.find(c => c.url === 'https://storage.example/put')!
    expect(put.method).toBe('PUT')
    expect((put.init.body as File).name).toBe('big.pdf')
    const [submit] = submitsTo('/api/marker')
    expect(formOf(submit).get('fileReference')).toBe('ref-1')
    expect(formOf(submit).get('fileId')).toBe('f1')
    expect(formOf(submit).get('file')).toBeNull()
  })
})

describe.each([
  { mode: 'free', endpoint: '/api/marker/local', service: 'Modal' },
  { mode: 'paid', endpoint: '/api/marker', service: 'API' },
])('PDF to Markdown page: batch, $mode mode', ({ mode, endpoint, service }) => {
  beforeEach(() => {
    localStorage.setItem('markerMode', mode)
    localStorage.setItem('markerApiKey', MARKER_KEY)
  })

  it('shows progress and saves a ZIP named after the folder', async () => {
    let finished = false
    jobs['a.pdf'] = slow(done('# a.pdf'))
    jobs['b.pdf'] = () => (finished ? done(PAGED) : processing())
    renderPage()
    pickFolder(pdf('a.pdf', { path: 'papers/a.pdf' }), pdf('b.pdf', { path: 'papers/b.pdf' }))
    convert()
    expect(headline()).toBe('Converting 2 PDFs')
    expect(screen.getByText(/^0 of 2 finished/)).toBeInTheDocument()
    expect(queryButton('Add to this conversion')).not.toBeInTheDocument()

    await progress(1, 2)
    finished = true
    await shows('2 PDFs converted')

    expect(submitsTo(endpoint).map(c => (formOf(c).get('file') as File).name)).toEqual(['a.pdf', 'b.pdf'])
    for (const call of submitsTo(endpoint)) expect(optionsOf(call)).toEqual(DEFAULT_OPTIONS)
    expect(selection()).toBeUndefined()

    const zip = await saveZip()
    expect(zip.name).toBe('papers_markdown.zip')
    expect(zip.files).toEqual({ 'a.md': '# a.pdf', 'b.md': 'One\n\nTwo' })
  })

  it('names the ZIP by time, numbers duplicate names and keeps image folders apart', async () => {
    vi.setSystemTime(new Date('2026-03-04T05:06:07.000Z'))
    let count = 0
    jobs['a.pdf'] = () => done('![](p.jpeg)', { 'p.jpeg': btoa(`image-${++count}`) })
    renderPage()
    pickFiles(pdf('a.pdf'))
    pickFiles(pdf('a.pdf', { size: 9 }))
    convert()
    await shows('2 PDFs converted')

    download()
    await sees(/^Download started: /)
    expect(linkDownloads[0].name).toMatch(/^converted_markdowns_2026-03-04T05-06-\d{2}\.zip$/)
    const zip = await JSZip.loadAsync(objectUrlBlobs[0])
    const names = Object.values(zip.files)
      .filter(f => !f.dir)
      .map(f => f.name)
      .sort()
    expect(names).toEqual(['a (1).md', 'a (1)_images/p.jpeg', 'a.md', 'a_images/p.jpeg'])
    expect(await zip.file('a.md')!.async('string')).toBe('![](a_images/p.jpeg)')
    expect(await zip.file('a (1).md')!.async('string')).toBe('![](a%20%281%29_images/p.jpeg)')
  })

  it('shows a failure beside its file, during and after the run', async () => {
    let finished = false
    jobs['a.pdf'] = () => done('A')
    jobs['bad.pdf'] = () => done('')
    jobs['c.pdf'] = () => (finished ? done('C') : processing())
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('bad.pdf'), pdf('c.pdf'))
    convert()

    await sees(BLANK_PDF)
    expect(row('bad.pdf')).toHaveTextContent(BLANK_PDF)
    finished = true
    await shows('2 of 3 PDFs converted')
    expect(row('bad.pdf')).toHaveTextContent(BLANK_PDF)
    expect(queryButton('Try bad.pdf again')).not.toBeInTheDocument()

    const zip = await saveZip()
    expect(zip.files).toEqual({ 'a.md': 'A', 'c.md': 'C' })
  })

  it.runIf(mode === 'free')('names the files that are only partly improved', async () => {
    jobs['b.pdf'] = () => ({ ...done('B'), warning: 'Skipped 1 of 2' })
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('b.pdf'))
    convert()
    await shows('2 PDFs converted')
    expect(row('b.pdf')).toHaveTextContent('Skipped 1 of 2')
    expect(row('a.pdf')).not.toHaveTextContent('Skipped')
  })

  it('gives each file its own reason when every file fails', async () => {
    const files = ['a', 'b', 'c', 'd'].map(n => pdf(`${n}.pdf`))
    for (const file of files) jobs[file.name] = () => done('')
    renderPage()
    pickFiles(...files)
    convert()
    await shows('Nothing was converted')

    for (const file of files) expect(row(file.name)).toHaveTextContent(BLANK_PDF)
    expect(queryButton(/^Download/)).not.toBeInTheDocument()
    expect(queryButton(/^Try /)).not.toBeInTheDocument()
    expect(submitsTo(endpoint)).toHaveLength(4)
  })

  it('retries a failed job once', async () => {
    jobs['a.pdf'] = () => jobError('flaky')
    jobs['b.pdf'] = () => jobError('flaky')
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('b.pdf'))
    convert()
    await shows('Nothing was converted')
    for (const name of ['a.pdf', 'b.pdf']) {
      expect(row(name)).toHaveTextContent('flaky')
    }
    expect(submitsTo(endpoint)).toHaveLength(4)
    expect(button('Try 2 again')).toBeEnabled()
  })

  it('cancels with nothing finished', async () => {
    jobs['a.pdf'] = processing
    jobs['b.pdf'] = processing
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('b.pdf'))
    convert()
    await until(() => expect(calls.filter(c => c.method === 'GET')).toHaveLength(2))
    click('Stop')
    await shows('Nothing was converted')

    expect(queryButton(/^Download/)).not.toBeInTheDocument()
    expect(button('Try 2 again')).toBeEnabled()
    expect(cancels().map(c => c.url).sort()).toEqual(
      mode === 'free' ? [`${MODAL}/cancel/0`, `${MODAL}/cancel/1`] : []
    )
  })

  it('keeps finished files after Cancel', async () => {
    jobs['a.pdf'] = slow(done('# a.pdf'))
    jobs['b.pdf'] = processing
    renderPage()
    pickFiles(pdf('a.pdf'), pdf('b.pdf'))
    convert()
    await progress(1, 2)
    click('Stop')
    await shows('1 of 2 PDFs converted')

    expect(row('b.pdf')).toHaveTextContent('Stopped')
    download()
    await sees('Download started: a.md')
    expect(await readText(objectUrlBlobs[0])).toBe('# a.pdf')
  })
})
