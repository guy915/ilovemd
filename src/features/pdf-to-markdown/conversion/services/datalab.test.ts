import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'
import { API_ENDPOINTS, MARKER_CONFIG, PDF_LIMITS } from '@/lib/marker/config'
import type { MarkerOptions } from '@/lib/marker/types'
import { convertFile } from '../convertFile'
import { createDatalabService } from './datalab'

const options: MarkerOptions = { ...MARKER_CONFIG.DEFAULT_OPTIONS }
const small = new File(['%PDF-'], 'a.pdf', { type: 'application/pdf' })
const large = new File(['%PDF-'], 'big.pdf', { type: 'application/pdf' })
Object.defineProperty(large, 'size', { value: PDF_LIMITS.MAX_PROXY_UPLOAD_SIZE + 1 })

const checkUrl = 'https://www.datalab.to/check/1?foo=bar'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const accepted = () => json({ success: true, request_check_url: checkUrl })
const upload = () => json({
  success: true, upload_url: 'https://storage.example.com/put', file_id: '7', reference: 'datalab://file-x',
})

let fetchMock: Mock

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const submit = (file = small) => createDatalabService('key').submit(file, options)

async function submittedJob() {
  fetchMock.mockResolvedValueOnce(accepted())
  return submit()
}

it('describes itself and cannot cancel', async () => {
  expect(createDatalabService('key')).toMatchObject({
    mode: 'paid',
    name: 'API',
    initialDelayMs: 0,
    batch: {
      maxConcurrent: MARKER_CONFIG.BATCH.MAX_CONCURRENT,
      maxRetries: MARKER_CONFIG.BATCH.MAX_RETRIES,
    },
  })
  expect((await submittedJob()).cancel).toBeUndefined()
})

describe('submitting a small file', () => {
  it('sends it through our API route with the key and options', async () => {
    await submittedJob()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(API_ENDPOINTS.MARKER)
    expect(init.method).toBe('POST')
    expect(init.body.get('file')).toBe(small)
    expect(init.body.get('apiKey')).toBe('key')
    expect(init.body.get('options')).toBe(JSON.stringify(options))
  })

  it.each([
    [413, false], [400, false], [408, true], [503, true],
  ])('rejects on %i (retryable: %s)', async (status, retryable) => {
    fetchMock.mockResolvedValueOnce(json({ success: false, error: 'nope' }, status))
    await expect(submit()).rejects.toMatchObject({
      message: expect.stringContaining(`API request failed: ${status}`), status, retryable,
    })
  })

  it.each([401, 402, 403])('stops the run on %i', async status => {
    fetchMock.mockResolvedValueOnce(json({ success: false, error: 'nope' }, status))
    await expect(submit()).rejects.toMatchObject({ message: 'nope', status, retryable: false, details: { stopsRun: true } })
  })

  it.each([
    [{}, MARKER_CONFIG.POLLING.RATE_LIMIT_DELAY_MS],
    [{ details: { retry_after: 7 } }, 7000],
  ])('waits after a 429 with %o', async (extra, retryAfterMs) => {
    fetchMock.mockResolvedValueOnce(json({ success: false, error: 'nope', ...extra }, 429))
    await expect(submit()).rejects.toMatchObject({ message: 'nope', retryable: true, details: { retryAfterMs } })
  })

  it.each([
    [{ success: false, error: 'No credits' }, 'No credits'],
    [{ success: false }, 'API request failed'],
    [{ success: true }, 'No status check URL returned from API'],
  ])('rejects the response %o', async (body, message) => {
    fetchMock.mockResolvedValueOnce(json(body))
    await expect(submit()).rejects.toThrow(message)
  })
})

describe('submitting a large file', () => {
  it('uploads it to storage and submits only the reference', async () => {
    fetchMock
      .mockResolvedValueOnce(upload())
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(accepted())

    await submit(large)

    expect(fetchMock.mock.calls[0][0]).toBe(API_ENDPOINTS.MARKER_UPLOAD_URL)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ apiKey: 'key', filename: 'big.pdf', size: large.size })
    expect(fetchMock.mock.calls[1][0]).toBe('https://storage.example.com/put')
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: large,
    })

    const [url, init] = fetchMock.mock.calls[2]
    expect(url).toBe(API_ENDPOINTS.MARKER)
    expect(init.body.get('file')).toBeNull()
    expect(init.body.get('fileReference')).toBe('datalab://file-x')
    expect(init.body.get('fileId')).toBe('7')
    expect(init.body.get('apiKey')).toBe('key')
    expect(init.body.get('options')).toBe(JSON.stringify(options))
  })

  it('shows the error from the upload URL request', async () => {
    fetchMock.mockResolvedValueOnce(json({ success: false, error: 'Invalid API key' }, 401))
    await expect(submit(large)).rejects.toMatchObject({
      message: 'Invalid API key', retryable: false, details: { stopsRun: true },
    })

    fetchMock.mockResolvedValueOnce(json({ success: true }))
    await expect(submit(large)).rejects.toThrow('Failed to prepare upload')
  })

  it('reports a failed storage upload', async () => {
    fetchMock.mockResolvedValueOnce(upload()).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(submit(large)).rejects.toThrow('Failed to upload the file to Marker storage. Check your internet connection')

    fetchMock.mockResolvedValueOnce(upload()).mockResolvedValueOnce(new Response('denied', { status: 403 }))
    await expect(submit(large)).rejects.toMatchObject({
      message: 'Failed to upload the file to Marker storage: 403', status: 403,
    })
  })
})

it('resumes a job by its URL', async () => {
  fetchMock.mockResolvedValueOnce(json({ success: true, status: 'processing' }))
  const job = createDatalabService('key').resume(checkUrl)
  expect(job.url).toBe(checkUrl)
  await job.poll()
  expect(fetchMock.mock.calls[0][0]).toContain(encodeURIComponent(checkUrl))
})

describe('polling', () => {
  const query = `${API_ENDPOINTS.MARKER}?checkUrl=${encodeURIComponent(checkUrl)}`

  it('sends the encoded check URL, with the key in a header only', async () => {
    const job = await submittedJob()
    fetchMock.mockResolvedValueOnce(json({ success: true, status: 'processing' }))

    expect(await job.poll()).toEqual({ success: true, status: 'processing' })
    expect(fetchMock.mock.calls[1]).toEqual([query, { headers: { 'x-api-key': 'key' }, signal: undefined }])
  })

  it('reports a failed check', async () => {
    const job = await submittedJob()
    fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }))
    await expect(job.poll()).rejects.toMatchObject({ message: 'Polling failed: 500', status: 500, retryable: true })
    fetchMock.mockResolvedValueOnce(json({ success: false }))
    await expect(job.poll()).rejects.toThrow('Polling failed')
  })

  it('fetches the markdown parts and images of a split result', async () => {
    const job = await submittedJob()
    const parts: Record<string, unknown> = {
      '': { success: true, status: 'complete', markdownParts: 2, imageNames: ['a b.jpeg'] },
      '&part=markdown&index=0': { success: true, markdown: 'Hello ' },
      '&part=markdown&index=1': { success: true, markdown: '![](a.jpeg)' },
      '&part=image&name=a%20b.jpeg': { success: true, images: { 'a b.jpeg': 'AAAA' } },
    }
    fetchMock.mockImplementation(async (url: string) => json(parts[url.slice(query.length)]))

    expect(await job.poll()).toEqual({
      success: true, status: 'complete', markdown: 'Hello ![](a.jpeg)', images: { 'a b.jpeg': 'AAAA' },
    })
  })

  it('keeps the parts it has when one fails', async () => {
    const job = await submittedJob()
    const split = () => json({ success: true, status: 'complete', markdownParts: 2 })
    fetchMock
      .mockResolvedValueOnce(split())
      .mockResolvedValueOnce(json({ success: true, markdown: 'A' }))
      .mockResolvedValueOnce(new Response('', { status: 500 }))
      .mockResolvedValueOnce(split())
      .mockResolvedValueOnce(json({ success: true, markdown: 'B' }))
    await expect(job.poll()).rejects.toThrow('Polling failed: 500')
    expect(await job.poll()).toMatchObject({ markdown: 'AB' })
    expect(fetchMock.mock.calls.at(-1)![0]).toContain('index=1')
  })

  it('keeps the warning of a split result', async () => {
    const job = await submittedJob()
    fetchMock
      .mockResolvedValueOnce(json({ success: true, status: 'complete', markdownParts: 1, warning: 'Page 2 is missing.' }))
      .mockResolvedValueOnce(json({ success: true, markdown: 'A' }))

    expect(await job.poll()).toMatchObject({ markdown: 'A', warning: 'Page 2 is missing.' })
  })
})

it('converts a file from submit to result, riding out a failed check', async () => {
  vi.useFakeTimers()
  fetchMock
    .mockResolvedValueOnce(accepted())
    .mockRejectedValueOnce(new Error('Temporary network error'))
    .mockResolvedValueOnce(json({ success: true, status: 'complete', markdown: '# Done' }))

  const promise = convertFile({ file: small }, createDatalabService('key'), options)
  await vi.runAllTimersAsync()

  expect(await promise).toEqual({ markdown: '# Done', images: {} })
})
