import { describe, it, expect } from 'vitest'
import { redactUrl, shouldLogUrl } from './url'

describe('redactUrl', () => {
  it.each([
    ['https://example.com', 'https://example.com'],
    ['https://user:pass@example.com/a', 'https://example.com/a'],
    ['//example.com/a#key', 'http://example.com/a?[REDACTED]'],
    ['relative?q=1', 'relative?q=1'],
    ['https://[bad?sig=1', 'https://[bad?[REDACTED]']
  ])('%s', (url, expected) => {
    expect(redactUrl(url)).toBe(expected)
  })
})

describe('shouldLogUrl', () => {
  it.each(['http://localhost:3000/?_rsc=abc', '/help?a=1&_rsc=abc', '/_next/static/x.js', '/__nextjs_font/x'])(
    'ignores the Next.js internal %s',
    url => expect(shouldLogUrl(url)).toBe(false)
  )

  it('keeps API requests', () => {
    expect(shouldLogUrl('/api/marker?checkUrl=x')).toBe(true)
  })
})
