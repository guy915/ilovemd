/**
 * Tests for the app shell: header with its diagnostic panel, footer, 404 and home.
 * Driven through the DOM inside the real LogProvider.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import type { ReactNode } from 'react'
import { LogProvider } from '@/features/diagnostics/LogContext'
import Header from './Header'
import Footer from './Footer'
import NotFound from '@/app/not-found'
import Home from '@/app/page'
import { TOOLS } from '@/lib/site'

const route = vi.hoisted(() => ({ pathname: '/' }))
vi.mock('next/navigation', () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ push: vi.fn() }),
}))

/** Keep jsdom from attempting real navigation when a link is clicked */
const stopNavigation = (event: Event) => event.preventDefault()

beforeEach(() => {
  sessionStorage.clear()
  route.pathname = '/'
  document.addEventListener('click', stopNavigation)
})

afterEach(() => {
  document.removeEventListener('click', stopNavigation)
  window.history.replaceState(null, '', '/')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const renderApp = (ui: ReactNode) => render(<LogProvider>{ui}</LogProvider>)

/** Header and footer, as on every page */
const shell = (page?: ReactNode) => (
  <>
    <Header />
    {page}
    <Footer />
  </>
)

/** As with #logs typed after the address */
const openLogs = () => act(() => {
  window.history.replaceState(null, '', '/#logs')
  window.dispatchEvent(new HashChangeEvent('hashchange'))
})
const queryPanel = () => screen.queryByRole('region', { name: 'Diagnostic logs' })

/** The open panel; it is only rendered while open, so this opens it first */
const panel = () => {
  if (!queryPanel()) openLogs()
  return queryPanel()!
}

/** Text of each rendered log entry, without timestamps */
const entries = () =>
  Array.from(panel().querySelectorAll('[title="Log ID (click to select)"]'), (id) =>
    id.parentElement!.textContent!.replace(/\[[^\]]*\] /, '')
  )

/**
 * Entries without ids or captured console output. React's development warnings are
 * logged by the app itself, which shifts ids depending on which test ran first.
 */
const actions = () =>
  entries()
    .filter((entry) => !entry.includes('Console Error'))
    .map((entry) => entry.replace(/^#\d+/, ''))

const MOUNTED = '#1INFO: Header component mounted - Page loaded'

function mockClipboard(writeText: (text: string) => Promise<void>) {
  const mock = vi.fn(writeText)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: mock } })
  return mock
}

describe('Header navigation', () => {
  it('links the logo home', () => {
    renderApp(<Header />)
    expect(screen.getByRole('link', { name: 'iLoveMD' })).toHaveAttribute('href', '/')
  })

  it('lists the header links in order, opening in the same tab', () => {
    renderApp(<Header />)
    const links = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link').slice(0, 2)

    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      TOOLS.map(({ title, href }) => [title, href])
    )
    expect(TOOLS.map((link) => link.href)).toEqual(['/pdf-to-markdown', '/merge-markdown'])
    links.forEach((link) => expect(link).not.toHaveAttribute('target'))
  })

  it('has a menu with every tool for phones, that closes with a link', () => {
    // jsdom has no dialogs
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true })
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false })
    renderApp(<Header />)
    expect(screen.queryByRole('navigation', { name: 'Menu' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    const links = within(screen.getByRole('navigation', { name: 'Menu' })).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(TOOLS.map(({ href }) => href))

    fireEvent.click(links[0])
    expect(screen.queryByRole('navigation', { name: 'Menu' })).not.toBeInTheDocument()
  })

  it('marks only the current page', () => {
    route.pathname = '/merge-markdown'
    renderApp(<Header />)

    expect(screen.getByRole('link', { name: 'Merge Markdown' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'PDF to Markdown' })).not.toHaveAttribute('aria-current')
  })

  it('logs a link click and the logo click', () => {
    renderApp(shell())

    fireEvent.click(screen.getByRole('link', { name: 'Merge Markdown' }))
    fireEvent.click(screen.getByRole('link', { name: 'iLoveMD' }))
    panel()

    expect(entries().slice(1)).toEqual([
      '#2INFO: Navigation clicked: Merge Markdown{\n  "href": "/merge-markdown"\n}',
      '#3INFO: Logo clicked - Navigating to home',
    ])
  })
})

describe('diagnostic panel', () => {
  it('has no button, and opens with #logs in the address', () => {
    renderApp(shell())
    expect(queryPanel()).not.toBeInTheDocument()
    expect(screen.queryByText(/logs/i)).not.toBeInTheDocument()

    openLogs()
    expect(queryPanel()).toBeInTheDocument()
  })

  it('is open at once on a page that is loaded with #logs', () => {
    window.history.replaceState(null, '', '/help#logs')
    renderApp(shell())
    expect(queryPanel()).toBeInTheDocument()
  })

  it.each([
    ['its close button', () => fireEvent.click(screen.getByRole('button', { name: 'Close logs' }))],
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
  ])('closes with %s, and cleans the address', (_, closeLogs) => {
    renderApp(shell())
    openLogs()
    fireEvent.keyDown(document, { key: 'Enter' })
    expect(queryPanel()).toBeInTheDocument()

    closeLogs()
    expect(queryPanel()).not.toBeInTheDocument()
    expect(window.location.hash).toBe('')
  })

  it('keeps the last 50 entries, with ids that keep counting', () => {
    // Advance the clock so repeated messages are not dropped as duplicates
    let now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 100))
    renderApp(shell())

    const link = screen.getByRole('link', { name: 'Merge Markdown' })
    for (let i = 0; i < 55; i++) fireEvent.click(link)
    panel()

    expect(entries()).toHaveLength(50)
    expect(entries()[0]).toMatch(/^#7INFO/)
    expect(entries().at(-1)).toMatch(/^#56INFO/)
  })

  it('keeps the log across a remount', () => {
    vi.useFakeTimers()
    const first = renderApp(shell())
    fireEvent.click(screen.getByRole('link', { name: 'iLoveMD' }))
    // Entries are saved after a one second pause
    act(() => void vi.advanceTimersByTime(1000))
    first.unmount()

    renderApp(shell())
    panel()

    expect(actions()).toEqual([
      'INFO: Header component mounted - Page loaded',
      'INFO: Logo clicked - Navigating to home',
      'INFO: Header component mounted - Page loaded',
    ])
    expect(entries().at(-1)).toMatch(/^#3INFO/)
  })

  it('clears the log and starts the ids again', () => {
    vi.useFakeTimers()
    const first = renderApp(shell())
    panel()

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))

    expect(entries()).toEqual([])
    expect(screen.getByText(/No logs yet/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'iLoveMD' }))
    expect(entries()).toEqual(['#1INFO: Logo clicked - Navigating to home'])

    act(() => void vi.advanceTimersByTime(1000))
    first.unmount()
    renderApp(<Header />)
    panel()
    expect(actions()).toEqual([
      'INFO: Logo clicked - Navigating to home',
      'INFO: Header component mounted - Page loaded',
    ])
  })

  it('renders each entry with id, time, type colour and JSON data', () => {
    window.history.replaceState(null, '', '/missing')
    renderApp(shell(<NotFound />))

    const error = within(panel()).getByText('ERROR:').closest<HTMLElement>('.mb-2')!
    expect(error).toHaveClass('text-danger')
    expect(error).toHaveTextContent('404 - Page not found')
    expect(error.textContent).toMatch(/^#\d\[\d{1,2}:\d{2}:\d{2}.*\] ERROR: /)
    expect(error.querySelector('pre')!.textContent).toMatch(
      /^\{\n {2}"pathname": "\/missing",\n {2}"timestamp": "[^"]+"\n\}$/
    )
  })

  it('copies the explanatory header followed by the logs, then logs success', async () => {
    const writeText = mockClipboard(() => Promise.resolve())
    renderApp(shell())
    fireEvent.click(screen.getByRole('link', { name: 'iLoveMD' }))
    fireEvent.click(screen.getByRole('link', { name: 'Merge Markdown' }))
    openLogs()

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))

    const copied = writeText.mock.calls[0][0]
      .replace(/^Date: .+$/m, 'Date: <date>')
      .replace(/^Session Start: .+$/m, 'Session Start: <time>')
      .replace(/^Browser: .+$/m, 'Browser: <agent>')
      .replace(/\[\d{1,2}:\d{2}:\d{2}[^\]]*\]/g, '[<time>]')
    expect(copied).toMatchInlineSnapshot(`
      "=== ABOUT THESE DIAGNOSTIC LOGS ===
      This is a diagnostic logging system that tracks all user interactions, application
      events, and errors that occur while using iLoveMD. These logs provide a complete
      timeline of what happened during your session, making it easier to troubleshoot issues
      and understand application behavior. If you encounter problems, share these logs when
      asking for help - they contain valuable context for debugging.

      === WHAT THIS TOOL TRACKS ===
      Navigation & Page Events:
      - Page loads and component mounts
      - Navigation link clicks (header, logo, home page)
      - Route changes and browser navigation

      User Interactions:
      - File uploads (drag-drop, browser selection)
      - File validation (success and failures with metadata)
      - Button clicks and form submissions
      - All tool interactions

      Application Events:
      - localStorage operations (API key saves, preference updates)
      - File processing operations
      - Download triggers
      - API calls with timing (request/response, duration)

      Error Tracking:
      - Validation errors (file size, type mismatches)
      - Network errors (API failures, timeouts)
      - 404 errors (invalid routes)
      - Application crashes (via ErrorBoundary)

      Performance Metrics:
      - API response times (milliseconds)
      - Polling durations
      - Total operation times

      === SESSION DETAILS ===
      Date: <date>
      Session Start: <time>
      Current URL: http://localhost:3000/#logs
      Browser: <agent>

      === STATISTICS ===
      Total Logs: 3
      ├─ Errors: 0
      ├─ Success: 0
      └─ Info: 3

      === LEGEND ===
      ERROR   - Errors, failures, exceptions (shown in red)
      SUCCESS - Successful operations, completions (shown in green)
      INFO    - General information, events (shown in gray)

      Log Format: #ID [timestamp] TYPE: message
      - ID: Sequential log number (persists across navigation)
      - Timestamp: When the event occurred
      - Data: Additional context (JSON format)

      === LOGS ===
      #1 [<time>] INFO: Header component mounted - Page loaded

      #2 [<time>] INFO: Logo clicked - Navigating to home

      #3 [<time>] INFO: Navigation clicked: Merge Markdown
      {
        "href": "/merge-markdown"
      }"
    `)

    await waitFor(() => expect(entries().at(-1)).toBe('#4SUCCESS: Logs copied to clipboard'))
    expect(within(panel()).getByText('SUCCESS:').closest('.mb-2')).toHaveClass('text-success')
  })

  it('logs a copy failure', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new Error('denied')
    mockClipboard(() => Promise.reject(failure))
    renderApp(shell())
    openLogs()

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))

    await waitFor(() =>
      expect(entries().at(-1)).toContain(
        'ERROR: Failed to copy logs to clipboard. Please check browser permissions.{\n  "error": "denied"\n}'
      )
    )
    expect(consoleError).toHaveBeenCalledWith('Failed to copy logs to clipboard:', failure)
    expect(queryPanel()).toBeInTheDocument()
  })
})

describe('Footer', () => {
  it('shows the current year', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2031-06-15T12:00:00Z'))
    renderApp(<Footer />)

    expect(screen.getByRole('contentinfo')).toHaveTextContent('© 2031 iLoveMD')
  })

  it('has no links', () => {
    renderApp(<Footer />)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

describe('404 page', () => {
  it.each(['/missing', '/a/very/deep/path'])('shows the path %s', (path) => {
    window.history.replaceState(null, '', path)
    renderApp(<NotFound />)

    expect(screen.getByRole('heading', { level: 1, name: "This page doesn't exist" })).toBeInTheDocument()
    expect(screen.getByText(path)).toBeInTheDocument()
  })

  it.each([
    ['Go to the home page', '/'],
    ['Get help', '/help'],
  ])('links %s to %s', (name, href) => {
    renderApp(<NotFound />)
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', href)
  })

  it('logs the Go Home click', () => {
    renderApp(shell(<NotFound />))
    fireEvent.click(screen.getByRole('link', { name: 'Go to the home page' }))
    panel()
    expect(entries().at(-1)).toContain('INFO: 404 page: Go Home button clicked')
  })
})

describe('home page', () => {
  it('has the heading, the two tools at the start and at the end, and the sample', () => {
    renderApp(<Home />)

    expect(screen.getByRole('heading', { level: 1, name: 'Turn PDFs into Markdown' })).toBeInTheDocument()
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([...TOOLS, ...TOOLS].map(({ href }) => href))
    expect(screen.getByRole('heading', { level: 2, name: 'What you get' })).toBeInTheDocument()
    expect(screen.getByLabelText('Markdown made from the sample page')).toHaveTextContent('## 3.4 Damped oscillation')
  })

  it.each(TOOLS.flatMap((tool) => [{ ...tool, text: tool.short, at: 0 }, { ...tool, text: tool.description, at: 1 }]))(
    'link $at of $title shows its text and logs the click',
    ({ title, text, href, at }) => {
      renderApp(<><Header /><main><Home /></main></>)
      const link = within(screen.getByRole('main')).getAllByRole('link').filter((a) => a.getAttribute('href') === href)[at]
      expect(link).toHaveTextContent(title)
      expect(link).toHaveTextContent(text)

      fireEvent.click(link)
      panel()

      expect(entries().at(-1)).toBe(
        `#2INFO: Tool link clicked: ${title}{\n  "href": "${href}",\n  "title": "${title}"\n}`
      )
    }
  )
})
