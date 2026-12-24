// Next.js internals (_rsc marks its page prefetches), and our own error reports
const IGNORED_URL_PARTS = ['/__nextjs', '/_next/static', '/webpack-hmr', '?_rsc=', '&_rsc=', '/api/client-error']
const SENSITIVE_HEADER = /authorization|api-key|token|cookie|secret|signature/i

export function shouldLogUrl(url: string | undefined): boolean {
  if (!url || url === 'Unknown URL') return false
  return !IGNORED_URL_PARTS.some(part => url.includes(part))
}

// Presigned upload URLs carry their signature in the query of a cross-origin URL
export function redactUrl(url: string): string {
  try {
    const parsed = new URL(url, window.location.href)
    const { origin, search, hash, username, password } = parsed
    if (origin === window.location.origin || !(search || hash || username || password)) return url

    parsed.username = parsed.password = parsed.search = parsed.hash = ''
    return search || hash ? `${parsed.href}?[REDACTED]` : parsed.href
  } catch {
    return url.replace(/[?#][\s\S]*/, '?[REDACTED]')
  }
}

/** Redacts a URL wherever an error message quotes it, as given or resolved */
export function redactUrlIn(text: string, url: string): string {
  const redacted = redactUrl(url)
  if (redacted === url) return text

  let resolved = url
  try {
    resolved = new URL(url, window.location.href).href
  } catch {
    // Unparsable: only the given form can appear
  }
  // Longest first, as one form can contain the other
  return [url, resolved]
    .sort((a, b) => b.length - a.length)
    .reduce((result, form) => result.split(form).join(redacted), text)
}

/** Record keys keep their casing; Headers lower-cases its names itself */
export function redactHeaders(headers: HeadersInit): Record<string, string> {
  const entries = headers instanceof Headers
    ? Array.from(headers)
    : Array.isArray(headers) ? headers : Object.entries(headers)

  return Object.fromEntries(
    entries.map(([name, value]) => [name, SENSITIVE_HEADER.test(name) ? '[REDACTED]' : value])
  )
}
