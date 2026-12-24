import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'
import { API_ENDPOINTS, MARKER_CONFIG, PDF_LIMITS } from '@/lib/marker/config'
import type { MarkerOptions } from '@/lib/marker/types'
import { convertFile } from '../convertFile'
import { createModalService, JOB_VISIBLE_GRACE_MS, wakeFreeConverter } from './modal'

const options: MarkerOptions = { ...MARKER_CONFIG.DEFAULT_OPTIONS }
const statusUrl = `${API_ENDPOINTS.CONVERTER}/status/abc`
const small = new File(['%PDF-'], 'a.pdf', { type: 'application/pdf' })
const large = new File(['%PDF-'], 'big.pdf', { type: 'application/pdf' })
Object.defineProperty(large, 'size', { value: PDF_LIMITS.MAX_PROXY_UPLOAD_SIZE + 1 })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const accepted = () => json({ success: true, request_check_url: statusUrl })
const directAccepted = () => json({ request_id: 'abc', request_check_url: '/status/abc' })

let fetchMock: Mock

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const submit = (file = small, key: string | null = null, opts = options) =>
  createModalService(key).submit(file, opts)

async function submittedJob() {
  fetchMock.mockResolvedValueOnce(accepted())
  return submit()
}

it('describes itself', () => {
  expect(createModalService(null)).toMatchObject({
    mode: 'free',
    name: 'Modal',
    initialDelayMs: MARKER_CONFIG.POLLING.INITIAL_DELAY_MS,
    batch: { maxConcurrent: 16, maxRetries: MARKER_CONFIG.BATCH.MAX_RETRIES },
  })
})

it('starts the converter once in a while, and ignores a failure', async () => {
  vi.useFakeTimers()
  fetchMock.mockResolvedValueOnce(json({ success: true, token: 'signed' })).mockResolvedValueOnce(json({}))
  await wakeFreeConverter()
  await wakeFreeConverter()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  const [url, init] = fetchMock.mock.calls[1]
  expect(url).toBe(`${API_ENDPOINTS.CONVERTER}/start-gpu`)
  expect(init.body.get('token')).toBe('signed')

  vi.advanceTimersByTime(10 * 60_000)
  fetchMock.mockRejectedValue(new TypeError('offline'))
  await wakeFreeConverter()
  expect(fetchMock).toHaveBeenCalledTimes(3)
})

describe('submitting a small file through our API route', () => {
  it('sends the file, the options and the Gemini key', async () => {
    fetchMock.mockResolvedValueOnce(accepted())
    await submit(small, 'gemini-key', { ...options, use_llm: true })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(API_ENDPOINTS.MARKER_LOCAL)
    expect(init.method).toBe('POST')
    expect(init.body.get('file')).toBe(small)
    expect(init.body.get('geminiApiKey')).toBe('gemini-key')
    expect(init.body.get('options')).toBe(JSON.stringify({ ...options, use_llm: true }))
  })

  it('leaves the Gemini key out if there is none', async () => {
    await submittedJob()
    expect(fetchMock.mock.calls[0][1].body.get('geminiApiKey')).toBeNull()
  })

  it.each([
    // 401: the upload token was too old, and the next attempt gets a new one
    [500, true], [503, true], [408, true], [401, true], [400, false], [413, false],
  ])('rejects on %i (retryable: %s)', async (status, retryable) => {
    fetchMock.mockResolvedValueOnce(json({ error: 'nope' }, status))
    await expect(submit()).rejects.toMatchObject({
      message: expect.stringContaining(`Conversion request failed: ${status}`), status, retryable,
    })
  })

  it.each([
    ['a retry_after', { error: 'Limit', retry_after: 90 }, { retryAfterMs: 90_000 }],
    ['an hourly limit in words', { error: 'Try again in an hour' }, { retryAfterMs: 45 * 60_000 }],
    ['a longer limit', { error: 'Daily limit reached' }, { stopsRun: true }],
    ['a 429 from a gateway', 'slow down', { retryAfterMs: MARKER_CONFIG.POLLING.RATE_LIMIT_DELAY_MS }],
  ])('classifies a 429 with %s', async (_name, body, details) => {
    vi.useFakeTimers({ now: new Date('2026-01-01T10:15:00Z') })
    fetchMock.mockResolvedValueOnce(json(body, 429))
    await expect(submit()).rejects.toMatchObject({ status: 429, details })
  })

  it('resumes a job by its URL, and only at our own app', async () => {
    const service = createModalService(null)
    fetchMock.mockResolvedValueOnce(json({}, 404))
    // No grace period: the job is not new
    expect(await service.resume(statusUrl).poll()).toMatchObject({ status: 'error' })
    expect(() => service.resume('https://evil.example/status/1')).toThrow('Invalid status URL')
  })

  it.each([
    [{ success: false, error: 'Quota used up' }, 'Quota used up'],
    [{ success: false }, 'Conversion request failed'],
    [{ success: true }, 'No status check URL returned from Modal'],
    [{ success: true, request_check_url: 'https://evil.example/status/1' }, 'Invalid status URL from the free conversion service'],
    [{ success: true, request_check_url: `${API_ENDPOINTS.CONVERTER}.evil.example/status/1` }, 'Invalid status URL from the free conversion service'],
  ])('rejects the response %o', async (body, message) => {
    fetchMock.mockResolvedValueOnce(json(body))
    await expect(submit()).rejects.toThrow(message)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('submitting a large file straight to Modal', () => {
  it('gets a token, uploads, and polls the absolute status URL', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ success: true, token: 'signed-token' }))
      .mockResolvedValueOnce(directAccepted())
      .mockResolvedValueOnce(json({ status: 'complete', markdown: '# Big' }))
    const { signal } = new AbortController()

    const job = await createModalService(null).submit(large, options, signal)

    expect(fetchMock.mock.calls[0]).toEqual([API_ENDPOINTS.MARKER_TOKEN, { method: 'POST', signal }])
    const [url, init] = fetchMock.mock.calls[1]
    expect(url).toBe(`${API_ENDPOINTS.CONVERTER}/marker`)
    expect(init.body.get('token')).toBe('signed-token')
    expect(init.body.get('output_format')).toBe('markdown')
    expect(init.body.get('api_key')).toBeNull()
    expect(await job.poll()).toMatchObject({ status: 'complete', markdown: '# Big' })
    expect(fetchMock.mock.calls[2][0]).toBe(statusUrl)
    expect(job.url).toBe(statusUrl)
  })

  it('sends no token field when protection is not configured', async () => {
    fetchMock.mockResolvedValueOnce(json({ token: null })).mockResolvedValueOnce(directAccepted())
    await submit(large)
    expect(fetchMock.mock.calls[1][1].body.get('token')).toBeNull()
  })

  it('requires a Gemini key for LLM mode', async () => {
    await expect(submit(large, '  ', { ...options, use_llm: true })).rejects.toThrow('Gemini API key is required')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports a failed token request', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(submit(large)).rejects.toThrow('Unable to prepare the upload. Check your internet connection')

    fetchMock.mockResolvedValueOnce(json({ error: 'Busy' }, 429))
    await expect(submit(large)).rejects.toMatchObject({ message: 'Unable to prepare the upload: 429 - Busy', status: 429 })
  })

  it('reports a failed upload', async () => {
    fetchMock.mockResolvedValueOnce(json({ token: 't' })).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(submit(large)).rejects.toThrow('Unable to reach the free conversion service. Check your internet connection')

    fetchMock.mockResolvedValueOnce(json({ token: 't' })).mockResolvedValueOnce(json({ error: 'Bad token' }, 401))
    await expect(submit(large)).rejects.toMatchObject({
      message: 'Conversion request failed: 401 - Bad token', retryable: true,
    })
  })

  it.each([
    [{}, 'Invalid response from the free conversion service'],
    [{ error: 'No GPU' }, 'No GPU'],
    [{ request_id: 'a', request_check_url: 'https://evil.example/status/a' }, 'Invalid status URL'],
  ])('rejects the response %o', async (body, message) => {
    fetchMock.mockResolvedValueOnce(json({ token: 't' })).mockResolvedValueOnce(json(body))
    await expect(submit(large)).rejects.toThrow(message)
  })
})

describe('polling', () => {
  it('asks Modal directly and passes images and the job error through', async () => {
    const job = await submittedJob()
    fetchMock.mockResolvedValueOnce(json({ status: 'complete', markdown: '![](a.jpeg)', images: { 'a.jpeg': 'AAAA' } }))
    expect(await job.poll()).toEqual({
      success: true, status: 'complete', markdown: '![](a.jpeg)', images: { 'a.jpeg': 'AAAA' },
    })
    expect(fetchMock.mock.calls[1]).toEqual([statusUrl, undefined])

    fetchMock.mockResolvedValueOnce(json({ status: 'error', error: 'Out of memory' }))
    expect(await job.poll()).toMatchObject({ status: 'error', error: 'Out of memory' })
  })

  it('reports a failed check', async () => {
    const job = await submittedJob()
    fetchMock.mockRejectedValueOnce(new Error('Poll error'))
    await expect(job.poll()).rejects.toMatchObject({ details: { network: true } })
    fetchMock.mockResolvedValueOnce(new Response('', { status: 503 }))
    await expect(job.poll()).rejects.toMatchObject({ message: 'Polling failed: 503', status: 503 })
  })

  it('treats 404 as processing for a new job, and as lost after the grace period', async () => {
    vi.useFakeTimers()
    const job = await submittedJob()
    fetchMock.mockImplementation(async () => json({}, 404))

    expect(await job.poll()).toEqual({ success: true, status: 'processing' })
    vi.advanceTimersByTime(JOB_VISIBLE_GRACE_MS)
    expect(await job.poll()).toEqual({
      success: true, status: 'error', error: 'The conversion job was lost. Please try again.',
    })
  })
})

it('asks Modal to cancel the job', async () => {
  const job = await submittedJob()
  fetchMock.mockResolvedValueOnce(json({}))
  await job.cancel!()
  expect(fetchMock.mock.calls[1]).toEqual([
    `${API_ENDPOINTS.CONVERTER}/cancel/abc`, { method: 'POST', keepalive: true },
  ])
})

it('converts a file from submit to result', async () => {
  vi.useFakeTimers()
  fetchMock
    .mockResolvedValueOnce(accepted())
    .mockResolvedValueOnce(json({ status: 'pending' }))
    .mockResolvedValueOnce(json({ status: 'complete', markdown: '# Done' }))

  const promise = convertFile({ file: small }, createModalService(null), options)
  await vi.runAllTimersAsync()

  expect(await promise).toEqual({ markdown: '# Done', images: {} })
  expect(fetchMock).toHaveBeenCalledTimes(3)
})

it('sends nothing when the site has no converter', async () => {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_CONVERTER_URL', '')
  try {
    const service = await import('./modal')
    await service.wakeFreeConverter()
    await expect(service.createModalService(null).submit(small, options)).rejects.toThrow('Free mode is not set up')
    expect(fetchMock).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllEnvs()
  }
})
