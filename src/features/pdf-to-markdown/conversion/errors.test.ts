import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  ConversionError, DAMAGED_PDF_ERROR, ENCRYPTED_PDF_ERROR, describeJobError, errorMessage, isTemporaryStatus, jobError,
  requestError, send, submitError,
} from './errors'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('describeJobError', () => {
  it.each([
    ['Unexpected error: Failed to load document (PDFium: Incorrect password error).', ENCRYPTED_PDF_ERROR],
    ['PDF is encrypted', ENCRYPTED_PDF_ERROR],
    ['Unexpected error: Failed to load document (PDFium: Data format error).', DAMAGED_PDF_ERROR],
    ['Unexpected error: CUDA out of memory', 'CUDA out of memory'],
    ['Rate limited', 'Rate limited'],
  ])('%s', (raw, expected) => {
    expect(describeJobError(raw)).toBe(expected)
  })
})

describe('the detail of a rejected request', () => {
  const message = async (body: string, status: number) =>
    (await submitError('API request failed', new Response(body, { status }))).message

  it('shows the error from a JSON body, not the raw JSON', async () => {
    expect(await message(JSON.stringify({ success: false, error: 'Invalid API key format' }), 400))
      .toBe('API request failed: 400 - Invalid API key format')
  })

  it('explains a request that is too large for the server', async () => {
    expect(await message('Request Entity Too Large', 413))
      .toBe('API request failed: 413 - File is too large to upload through the server. Try a smaller PDF.')
  })

  it('cuts long text that is not JSON at 200 characters', async () => {
    expect(await message('x'.repeat(500), 502)).toBe(`API request failed: 502 - ${'x'.repeat(200)}...`)
  })

  it('leaves the detail out when the body is empty', async () => {
    expect((await requestError('Polling failed', new Response('', { status: 503 }))).message)
      .toBe('Polling failed: 503')
  })
})

describe('what a failure means', () => {
  it.each([
    [{}, true],
    [{ retryable: false }, false],
    [{ badFile: true }, false],
    [{ stopsRun: true }, false],
  ])('%o is retryable: %s', (details, retryable) => {
    expect(new ConversionError('x', details).retryable).toBe(retryable)
  })

  it.each([[400, false], [404, false], [408, true], [429, true], [500, true], [200, true]])('status %i is temporary: %s', (status, expected) => {
    expect(isTemporaryStatus(status)).toBe(expected)
  })

  it('reads the message of anything thrown', () => {
    expect([errorMessage(new Error('a')), errorMessage('b')]).toEqual(['a', 'b'])
  })

  it('names the service of a failed job', () => {
    expect(jobError('Modal', undefined).message).toBe('Conversion failed on Modal')
    expect(jobError('Modal', 'PDF is encrypted')).toMatchObject({ details: { badFile: true } })
  })
})

describe('what the visitor sees', () => {
  const rejected = async (body: string, status: number) =>
    (await submitError('P', new Response(body, { status }))).visitorMessage

  it('is only the reason when the service gives one', async () => {
    expect(jobError('Modal', 'PDF is encrypted').visitorMessage).toBe(ENCRYPTED_PDF_ERROR)
    expect(await rejected(JSON.stringify({ error: 'File too small to be a valid PDF' }), 400))
      .toBe('File too small to be a valid PDF')
    expect(await rejected('', 413)).toBe('File is too large to upload through the server. Try a smaller PDF.')
  })

  it('is the full message when there is no clear reason', async () => {
    expect(jobError('Modal', undefined).visitorMessage).toBe('Conversion failed on Modal')
    expect(await rejected('Bad gateway', 502)).toBe('P: 502 - Bad gateway')
  })
})

describe('a rejected submit', () => {
  const rejection = (body: unknown, status: number) => new Response(JSON.stringify(body), { status })

  it.each([
    [{ retry_after: 60 }, 60_000],
    [{ details: { retry_after: 2 } }, 2000],
    [{ retry_after: 0 }, undefined],
    [{ retry_after: '60' }, undefined],
  ])('reads retry_after from %o', async (extra, retryAfterMs) => {
    const classify = vi.fn(() => ({}))
    await submitError('P', rejection({ error: 'e', ...extra }, 429), classify)
    expect(classify).toHaveBeenCalledWith({ status: 429, reason: 'e', fromService: true, retryAfterMs })
  })

  it('marks a request that is too large as a bad file', async () => {
    expect((await submitError('P', new Response('', { status: 413 }))).details.badFile).toBe(true)
  })

  it('shows only the sentence of the service when it is about the whole run', async () => {
    const error = await submitError('P', rejection({ error: 'No credits' }, 402), () => ({ stopsRun: true }))
    expect(error).toMatchObject({ message: 'No credits', status: 402, retryable: false })
    const fromGateway = await submitError('P', new Response('Slow down', { status: 429 }), () => ({ retryAfterMs: 1 }))
    expect(fromGateway.message).toBe('P: 429 - Slow down')
  })
})

describe('send', () => {
  it('makes a missing response a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(send('Polling failed', '/x')).rejects.toMatchObject({
      message: 'Polling failed. Check your internet connection and try again.', details: { network: true },
    })
  })

  it('passes an abort on as it is', async () => {
    const abort = new DOMException('Aborted', 'AbortError')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort))
    await expect(send('P', '/x', { signal: AbortSignal.abort() })).rejects.toBe(abort)
  })
})
