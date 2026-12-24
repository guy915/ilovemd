/** Sends crashes in a visitor's browser to our server, without anything private in them. */
const REPORT_URL = '/api/client-error'
const MAX_REPORTS = 5
const EXTENSION = /(chrome|moz|safari-web)-extension:/

const reported = new Set<string>()

/** Error texts may quote file names, URL queries and keys */
export function scrub(text: string): string {
  return text
    .slice(0, 4000)
    // A name can contain spaces, so everything back to a colon, slash, quote or line start goes
    .replace(/[^:/\\"\n]*\.(pdf|markdown|md)(?![A-Za-z0-9_])/gi, '[file]')
    // Stops before the :line:column of a stack frame
    .replace(/\?[^\s'"<>)]+?(?=(:\d+){1,2}(?![^\s)])|[\s'"<>)]|$)/g, '?[query]')
    // Long runs with a digit look like keys; our own build's paths don't count
    .replace(/(\/_next\/[^\s'"():]*)|[A-Za-z0-9._-]{20,}/g, (match, buildPath) =>
      buildPath || !/\d/.test(match) ? match : '[key]'
    )
}

/** `error` is what was thrown, if anything; `source` is the script it came from */
export function reportError(error: unknown, message: string, source = ''): void {
  try {
    if (process.env.NODE_ENV !== 'production' || reported.size >= MAX_REPORTS) return

    const { name, stack } = (error ?? {}) as { name?: unknown; stack?: unknown }
    const trace = typeof stack === 'string' ? stack : ''
    if (name === 'AbortError' || (!error && message === 'Script error.')) return
    if (EXTENSION.test(trace) || EXTENSION.test(source)) return

    const text = scrub(message).slice(0, 300)
    if (reported.has(text)) return
    reported.add(text)

    fetch(REPORT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        stack: scrub(trace).slice(0, 1500),
        path: window.location.pathname.slice(0, 200),
      }),
      keepalive: true,
    }).catch(() => {})
  } catch {
    // Reporting must never add an error of its own
  }
}
