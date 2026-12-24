import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { captureNetwork } from './network'

const PRESIGNED = 'https://bucket.example.com/upload/a.pdf?X-Amz-Signature=sig123#frag'
const REDACTED = 'https://bucket.example.com/upload/a.pdf?[REDACTED]'

const log = vi.fn()
const entry = (message: string) => log.mock.calls.find(call => call[1] === message)?.[2]
const loggedHeaders = () => JSON.parse(entry('Network Request (fetch)').headers)

describe('captureNetwork', () => {
  const realFetch = window.fetch
  const { open: realOpen, send: realSend } = XMLHttpRequest.prototype
  const fetchMock = vi.fn<typeof fetch>()
  const openMock = vi.fn()
  const sendMock = vi.fn()
  let restore: () => void

  beforeEach(() => {
    log.mockReset()
    fetchMock.mockReset().mockImplementation(async () => new Response('ok'))
    openMock.mockReset()
    sendMock.mockReset()
    window.fetch = fetchMock
    XMLHttpRequest.prototype.open = openMock
    XMLHttpRequest.prototype.send = sendMock
    restore = captureNetwork(log)
  })

  afterEach(() => {
    restore()
    window.fetch = realFetch
    XMLHttpRequest.prototype.open = realOpen
    XMLHttpRequest.prototype.send = realSend
    vi.restoreAllMocks()
  })

  it('logs a URL input', async () => {
    await fetch(new URL('https://api.example.com/test'))

    expect(entry('Network Request (fetch)')).toMatchObject({ method: 'GET', url: 'https://api.example.com/test' })
  })

  it('takes method and headers from a Request without consuming its body', async () => {
    const request = new Request('https://api.example.com/test', {
      method: 'POST',
      headers: { 'X-Api-Key': 'key', Accept: 'text/plain' },
      body: 'payload'
    })

    await fetch(request)

    expect(entry('Network Request (fetch)').method).toBe('POST')
    expect(loggedHeaders()).toMatchObject({ 'x-api-key': '[REDACTED]', accept: 'text/plain' })
    expect(request.bodyUsed).toBe(false)
    expect(fetchMock.mock.calls[0]).toHaveLength(1)
    expect(fetchMock.mock.calls[0][0]).toBe(request)
  })

  it('lets init override the Request', async () => {
    const request = new Request('https://api.example.com/test', { headers: { Accept: 'text/plain' } })

    await fetch(request, { method: 'PUT', headers: { Accept: 'text/html' } })

    expect(entry('Network Request (fetch)').method).toBe('PUT')
    expect(loggedHeaders()).toEqual({ Accept: 'text/html' })
  })

  it.each<[string, HeadersInit, string]>([
    ['Headers', new Headers({ Authorization: 'a', Accept: 'b' }), 'authorization'],
    ['an array of pairs', [['Authorization', 'a'], ['Accept', 'b']], 'Authorization'],
    ['a record', { Authorization: 'a', Accept: 'b' }, 'Authorization']
  ])('logs headers given as %s', async (_, headers, name) => {
    await fetch('/api', { headers })

    expect(loggedHeaders()[name]).toBe('[REDACTED]')
    expect(Object.values(loggedHeaders()).sort()).toEqual(['[REDACTED]', 'b'])
  })

  it('redacts cookie, secret and signature headers', async () => {
    await fetch('/api', { headers: { Cookie: 'a', 'X-Client-Secret': 'b', 'X-Signature': 'c' } })

    expect(Object.values(loggedHeaders())).toEqual(['[REDACTED]', '[REDACTED]', '[REDACTED]'])
  })

  it('logs "None" without headers', async () => {
    await fetch(new Request('https://api.example.com/test'))

    expect(loggedHeaders()).toBe('None')
  })

  it('redacts a presigned URL and userinfo but passes the original arguments on', async () => {
    const url = PRESIGNED.replace('//', '//user:pass@')
    const init = { method: 'PUT', body: 'data' }

    await fetch(url, init)

    expect(entry('Network Request (fetch)').url).toBe(REDACTED)
    expect(entry('Network Response (fetch)').url).toBe(REDACTED)
    expect(fetchMock.mock.calls[0][0]).toBe(url)
    expect(fetchMock.mock.calls[0][1]).toBe(init)
  })

  it('redacts a presigned URL in the error entry and rethrows the same error', async () => {
    const error = new TypeError(`Failed to fetch ${PRESIGNED}`)
    fetchMock.mockRejectedValue(error)

    await expect(fetch(PRESIGNED)).rejects.toBe(error)

    expect(entry('Network Error (fetch)')).toMatchObject({ url: REDACTED, error: `Failed to fetch ${REDACTED}` })
    expect(JSON.stringify(log.mock.calls)).not.toContain('sig123')
  })

  it.each(['/api/marker?id=1', `${window.location.origin}/api/marker?id=1`])('keeps %s as it is', async url => {
    await fetch(url)

    expect(entry('Network Request (fetch)').url).toBe(url)
  })

  it('returns the response and reports on the console when logging throws', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    log.mockImplementation(() => {
      throw new Error('log failed')
    })
    const response = new Response('ok')
    fetchMock.mockResolvedValue(response)

    await expect(fetch('/api')).resolves.toBe(response)

    expect(report).toHaveBeenCalledWith('Failed to log fetch response:', expect.any(Error))
  })

  it.each([['load', 'Network Response (XHR)'], ['error', 'Network Error (XHR)']])(
    'redacts a presigned XHR URL on %s',
    (event, message) => {
      const xhr = new XMLHttpRequest()

      xhr.open('PUT', PRESIGNED)
      xhr.send('data')
      xhr.dispatchEvent(new Event(event))

      expect(entry('Network Request (XHR)').url).toBe(REDACTED)
      expect(entry(message).url).toBe(REDACTED)
      expect(openMock).toHaveBeenCalledWith('PUT', PRESIGNED, true, undefined, undefined)
      expect(sendMock).toHaveBeenCalledWith('data')
    }
  )

  it('sends the XHR when logging throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    log.mockImplementation(() => {
      throw new Error('log failed')
    })
    const xhr = new XMLHttpRequest()

    xhr.open('GET', '/api')
    xhr.send()

    expect(() => xhr.dispatchEvent(new Event('load'))).not.toThrow()
    expect(sendMock).toHaveBeenCalled()
  })

  it('restores fetch and XHR on cleanup', () => {
    restore()

    expect(window.fetch).toBe(fetchMock)
    expect(XMLHttpRequest.prototype.open).toBe(openMock)
    expect(XMLHttpRequest.prototype.send).toBe(sendMock)
  })

  it('does not wrap twice', () => {
    const wrapped = window.fetch

    captureNetwork(log)()

    expect(window.fetch).toBe(wrapped)
  })
})
