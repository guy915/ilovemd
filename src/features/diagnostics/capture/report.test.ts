import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const fetchMock = vi.fn()
const sent = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))

// A fresh module is a fresh page load
const load = () => import('./report')

beforeEach(() => {
  vi.resetModules()
  fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('NODE_ENV', 'production')
  window.history.pushState(null, '', '/pdf-to-markdown?name=private')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('scrub', () => {
  it.each([
    ['Cannot read My Tax Return (1).pdf', '[file]'],
    ["Error: can't open Sam's notes.MD now", 'Error:[file] now'],
    ['Failed: "a b.markdown"', 'Failed: "[file]"'],
    ['GET https://x.test/f?X-Amz-Signature=abc&n=1 failed', 'GET https://x.test/f?[query] failed'],
    ['at f (https://x.test/a.js?v=2:10:5)', 'at f (https://x.test/a.js?[query]:10:5)'],
    ['bad key AbC123_def456-ghi789JKL', 'bad key [key]'],
    ['at https://x.test/_next/static/chunks/0123456789abcdef0123.js:1:2', 'at https://x.test/_next/static/chunks/0123456789abcdef0123.js:1:2'],
    ['Cannot read properties of undefined (reading x)', 'Cannot read properties of undefined (reading x)'],
  ])('turns %s into %s', async (text, scrubbed) => {
    expect((await load()).scrub(text)).toBe(scrubbed)
  })
})

describe('reportError', () => {
  it('sends the scrubbed message and stack, and only the path', async () => {
    const { reportError } = await load()
    const error = new Error('No file secret.pdf')

    reportError(error, String(error))

    expect(fetchMock).toHaveBeenCalledWith('/api/client-error', expect.objectContaining({ method: 'POST', keepalive: true }))
    const [body] = sent()
    expect(Object.keys(body)).toEqual(['message', 'stack', 'path'])
    expect(body.message).toBe('Error:[file]')
    expect(body.stack).not.toContain('secret')
    expect(body.path).toBe('/pdf-to-markdown')
  })

  it('sends each message once, and at most 5 per page load', async () => {
    const { reportError } = await load()

    for (const message of ['a', 'a', 'b', 'c', 'd', 'e', 'f']) reportError(new Error(message), message)

    expect(sent().map(body => body.message)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('skips errors that are not ours', async () => {
    const { reportError } = await load()

    reportError(null, 'Script error.')
    reportError(new DOMException('stopped', 'AbortError'), 'AbortError: stopped')
    reportError({ stack: 'at x (chrome-extension://abc/c.js:1:1)' }, 'one')
    reportError(new Error('two'), 'two', 'moz-extension://abc/c.js')
    reportError({ stack: 'at safari-web-extension://abc' }, 'three')

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('stays quiet outside production', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    ;(await load()).reportError(new Error('x'), 'x')

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('never throws', async () => {
    const { reportError } = await load()
    fetchMock.mockRejectedValueOnce(new TypeError('offline')).mockImplementationOnce(() => {
      throw new Error('blocked')
    })

    expect(() => reportError(null, 'first')).not.toThrow()
    expect(() => reportError(null, 'second')).not.toThrow()
  })

  it('receives uncaught errors and rejections, but not failed resources, and stays out of the Logs panel', async () => {
    const { captureErrors } = await import('./errors')
    const { shouldLogUrl } = await import('./url')
    const log = vi.fn()
    const restore = captureErrors(log)

    window.dispatchEvent(new ErrorEvent('error', { message: 'uncaught', error: new Error('uncaught') }))
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error('rejected') }))
    const img = document.body.appendChild(document.createElement('img'))
    img.dispatchEvent(new Event('error'))
    img.remove()
    restore()

    expect(sent().map(body => body.message)).toEqual(['uncaught', 'Error: rejected'])
    expect(shouldLogUrl('/api/client-error')).toBe(false)
  })
})
