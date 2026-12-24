import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'
import { MARKER_CONFIG, PDF_LIMITS } from '@/lib/marker/config'
import type { MarkerOptions, MarkerPollResponse } from '@/lib/marker/types'
import { convertFile, MAX_POLL_FAILURES, POLL_FAILURE_MS, POLL_TIMEOUT_MS, type ConversionEvents, type ConversionSource } from './convertFile'
import { CANCELLED_ERROR, ConversionError, DAMAGED_PDF_ERROR, DAMAGED_PICTURE_ERROR, ENCRYPTED_PDF_ERROR, NO_TEXT_FOUND_ERROR } from './errors'
import type { ConversionService } from './types'

const { POLLING } = MARKER_CONFIG
const file = new File(['%PDF-'], 'a.pdf', { type: 'application/pdf' })
const options: MarkerOptions = { ...MARKER_CONFIG.DEFAULT_OPTIONS }

const processing: MarkerPollResponse = { success: true, status: 'processing' }
const complete = (markdown?: string): MarkerPollResponse => ({ success: true, status: 'complete', markdown })

let poll: Mock
let cancel: Mock
let submit: Mock
let resume: Mock
let service: ConversionService

beforeEach(() => {
  vi.useFakeTimers()
  poll = vi.fn().mockResolvedValue(complete('# ok'))
  cancel = vi.fn().mockResolvedValue(undefined)
  submit = vi.fn().mockResolvedValue({ url: 'job-url', poll, cancel })
  resume = vi.fn((url: string) => ({ url, poll, cancel }))
  service = {
    mode: 'free',
    name: 'Test',
    initialDelayMs: 0,
    submit,
    resume,
    batch: { maxConcurrent: 1, maxRetries: 0 },
  }
})

afterEach(() => {
  vi.useRealTimers()
})

/** Run a conversion to its end, and return the result or the error */
async function run(extra: ConversionEvents = {}, opts = options, source: ConversionSource = { file }) {
  const outcome = convertFile(source, service, opts, extra).catch((error: ConversionError) => error)
  await vi.runAllTimersAsync()
  return outcome
}

describe('a successful conversion', () => {
  it('submits, polls and returns the markdown', async () => {
    const { signal } = new AbortController()
    const onAccepted = vi.fn()
    const onConnection = vi.fn()
    expect(await run({ signal, onAccepted, onConnection })).toStrictEqual({ markdown: '# ok', images: {} })
    // Both requests get their own signal, which also ends on a time limit
    expect(submit).toHaveBeenCalledWith(file, options, expect.any(AbortSignal))
    expect(poll).toHaveBeenCalledWith(expect.any(AbortSignal))
    expect(onAccepted.mock.calls).toEqual([['job-url']])
    expect(onConnection.mock.calls).toEqual([[true], [true]])
  })

  it('resumes a job by its URL, without sending anything or waiting first', async () => {
    service.initialDelayMs = 60_000
    const onAccepted = vi.fn()
    const promise = convertFile({ jobUrl: 'old-url' }, service, options, { onAccepted })
    await vi.advanceTimersByTimeAsync(0)
    expect(await promise).toMatchObject({ markdown: '# ok' })
    expect(resume).toHaveBeenCalledWith('old-url')
    expect(onAccepted).toHaveBeenCalledWith('old-url')
    expect(submit).not.toHaveBeenCalled()
  })

  it('decodes the images, and warns about broken ones and what the service says', async () => {
    poll.mockResolvedValue({ ...complete('![](a.png)'), images: { 'a.png': 'AAAA', 'b.png': '!' }, warning: 'No LLM.' })
    const result = await run()
    expect(result).toMatchObject({ warning: 'No LLM. 1 image could not be read and was left out.' })
    expect(Object.keys((result as { images: object }).images)).toEqual(['a.png'])
  })

  it.each([
    [{ paginate: false }, 'One\n\nTwo'],
    [{ paginate: true, pageFormat: undefined }, 'One\n\n---\n\nTwo'],
    [{ paginate: true, pageFormat: 'with_numbers' as const }, 'One\n\nPage: 1\n\n---\n\nTwo\n\nPage: 2'],
  ])('cleans up page markers for %o', async (pages, expected) => {
    const rule = '-'.repeat(48)
    poll.mockResolvedValue(complete(`{0}${rule}\n\nOne\n\n{1}${rule}\n\nTwo\n`))
    expect(await run({}, { ...options, ...pages })).toMatchObject({ markdown: expected })
  })

  it('waits for the initial delay of the service before the first check', async () => {
    service.initialDelayMs = POLLING.INITIAL_DELAY_MS
    const promise = convertFile({ file }, service, options)
    await vi.advanceTimersByTimeAsync(POLLING.INITIAL_DELAY_MS - 1)
    expect(poll).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(poll).toHaveBeenCalledTimes(1)
    await promise
  })

  it('polls fast at first and slowly after the fast phase', async () => {
    poll.mockResolvedValue(processing)
    const controller = new AbortController()
    const promise = convertFile({ file }, service, options, { signal: controller.signal }).catch(() => {})
    await vi.advanceTimersByTimeAsync(0)
    expect(poll).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(POLLING.INTERVAL_MS)
    expect(poll).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(POLLING.FAST_PHASE_MS)
    const before = poll.mock.calls.length
    await vi.advanceTimersByTimeAsync(POLLING.SLOW_INTERVAL_MS * 10)
    expect(poll.mock.calls.length - before).toBe(10)
    controller.abort()
    await promise
  })

  it('checks more often at first where the service allows it', async () => {
    poll.mockResolvedValue(processing)
    service.quickChecks = { intervalMs: 500, phaseMs: 5000 }
    const controller = new AbortController()
    const promise = convertFile({ file }, service, options, { signal: controller.signal }).catch(() => {})
    await vi.advanceTimersByTimeAsync(5000)
    expect(poll).toHaveBeenCalledTimes(11)
    await vi.advanceTimersByTimeAsync(POLLING.INTERVAL_MS)
    expect(poll).toHaveBeenCalledTimes(12)
    controller.abort()
    await promise
  })
})

describe('checks before sending', () => {
  const sized = (size: number) => Object.defineProperty(new File(['%PDF-'], 'a.pdf'), 'size', { value: size })

  it.each([
    ['an empty file', new File([], 'a.pdf'), 'This file is empty.'],
    ['a file over the limit', sized(PDF_LIMITS.MAX_FILE_SIZE + 1), 'This file is larger than'],
    ['a file without a PDF header', new File(['x'.repeat(2000) + '%PDF-'], 'a.pdf'), DAMAGED_PDF_ERROR],
    ['a picture that is none', new File(['hello'], 'a.png'), DAMAGED_PICTURE_ERROR],
  ])('refuses %s', async (_name, bad, message) => {
    const error = await run({}, options, { file: bad })
    expect(error).toMatchObject({ message: expect.stringContaining(message), details: { badFile: true }, retryable: false })
    expect(submit).not.toHaveBeenCalled()
  })

  it('sends a picture without the page range, which is for PDFs', async () => {
    const picture = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'a.jpg')
    expect(await run({}, { ...options, page_range: '2-3' }, { file: picture })).toMatchObject({ markdown: '# ok' })
    expect(submit.mock.calls[0][1].page_range).toBe('')
    await run({}, { ...options, page_range: '2-3' })
    expect(submit.mock.calls[1][1].page_range).toBe('2-3')
  })

  it('accepts a header within the first 1024 bytes, and a file at the limit', async () => {
    expect(await run({}, options, { file: new File(['junk\n%PDF-'], 'a.pdf') })).toMatchObject({ markdown: '# ok' })
    expect(await run({}, options, { file: sized(PDF_LIMITS.MAX_FILE_SIZE) })).toMatchObject({ markdown: '# ok' })
  })
})

describe('failures', () => {
  it('reports a submit failure', async () => {
    submit.mockRejectedValue(new Error('Submit failed'))
    const error = await run()
    expect(error).toBeInstanceOf(ConversionError)
    expect(error).toMatchObject({ message: 'Submit failed', retryable: true })
  })

  it('names the service when the error has no message', async () => {
    submit.mockRejectedValue(new Error())
    expect(await run()).toMatchObject({ message: 'An error occurred during test conversion' })
  })

  it('ends a submit that takes too long, and stops the job if it is accepted later', async () => {
    let accept = () => {}
    submit.mockImplementation(() => new Promise(resolve => (accept = () => resolve({ url: 'u', poll, cancel }))))
    const outcome = convertFile({ file }, service, options).catch((error: ConversionError) => error)
    await vi.advanceTimersByTimeAsync(6 * 60_000 + 1000)
    expect(await outcome).toMatchObject({ message: 'Sending the file took too long.', retryable: true })
    expect(submit.mock.calls[0][2].aborted).toBe(true)
    accept()
    await vi.advanceTimersByTimeAsync(0)
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it('rides out failed checks, and counts again after a success', async () => {
    const failure = new Error('Poll failed')
    for (let i = 0; i < 20; i++) poll.mockRejectedValueOnce(failure)
    poll.mockResolvedValueOnce(processing)
    for (let i = 0; i < 20; i++) poll.mockRejectedValueOnce(failure)
    expect(await run()).toMatchObject({ markdown: '# ok' })
  })

  it('gives up on failing checks after a while, but keeps the job', async () => {
    poll.mockRejectedValue(new ConversionError('Polling failed: 500.', { status: 500 }))
    const startedAt = Date.now()
    expect(await run()).toMatchObject({
      message: 'Polling failed: 500. The conversion may still be running: retry to look for the result.',
      retryable: false,
      details: { jobKept: true },
    })
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(POLL_FAILURE_MS)
    expect(cancel).not.toHaveBeenCalled()
  })

  it('limits each check, longer every time, and needs several failures to give up', async () => {
    poll.mockImplementation(() => new Promise(() => {}))
    const promise = convertFile({ file }, service, options).catch((error: ConversionError) => error)
    await vi.advanceTimersByTimeAsync(POLL_TIMEOUT_MS)
    expect(poll.mock.calls[0][0].aborted).toBe(true)
    await vi.runAllTimersAsync()
    expect(await promise).toMatchObject({ details: { jobKept: true } })
    expect(poll).toHaveBeenCalledTimes(MAX_POLL_FAILURES)
  })

  it('stops at once when the service answers no', async () => {
    poll.mockRejectedValue(new ConversionError('Polling failed: 401', { status: 401 }))
    expect(await run()).toMatchObject({ message: 'Polling failed: 401', status: 401, retryable: false })
    expect(poll).toHaveBeenCalledTimes(1)
  })

  it('reports a lost connection, and waits while the browser is offline', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    poll.mockRejectedValueOnce(new ConversionError('No connection', { network: true }))
    const onConnection = vi.fn()
    const promise = convertFile({ file }, service, options, { onConnection })
    await vi.advanceTimersByTimeAsync(3600_000)
    expect(poll).toHaveBeenCalledTimes(1)
    expect(onConnection.mock.calls).toEqual([[true], [false]])
    online.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    await vi.runAllTimersAsync()
    expect(await promise).toMatchObject({ markdown: '# ok' })
    online.mockRestore()
  })

  it('waits longer after a 429 and does not count it', async () => {
    const limited = new ConversionError('Polling failed: 429 - Too many requests', { status: 429 })
    for (let i = 0; i < 6; i++) poll.mockRejectedValueOnce(limited)
    const promise = convertFile({ file }, service, options)
    await vi.advanceTimersByTimeAsync(POLLING.RATE_LIMIT_DELAY_MS - 1)
    expect(poll).toHaveBeenCalledTimes(1)
    await vi.runAllTimersAsync()
    expect(await promise).toMatchObject({ markdown: '# ok' })
  })

  it.each([
    [undefined, 'Conversion failed on Test', { retryable: true }],
    ['Unexpected error: CUDA out of memory', 'Conversion failed on Test: CUDA out of memory', { retryable: true }],
    ['PDF is encrypted', `Conversion failed on Test: ${ENCRYPTED_PDF_ERROR}`, { retryable: false, details: { badFile: true } }],
    [
      'Failed to load document (PDFium: Data format error).',
      `Conversion failed on Test: ${DAMAGED_PDF_ERROR}`,
      { retryable: false, details: { badFile: true } },
    ],
    ['Job timed out', 'Conversion failed on Test: Job timed out', { retryable: false }],
    ['Gemini did not accept the API key.', 'Conversion failed on Test: Gemini did not accept the API key.', { details: { stopsRun: true } }],
  ])('reports a failed job: %s', async (reason, message, details) => {
    poll.mockResolvedValue({ success: true, status: 'error', error: reason })
    expect(await run()).toMatchObject({ message, ...details })
  })

  it('reports a completed job without content', async () => {
    poll.mockResolvedValue(complete())
    expect(await run()).toMatchObject({ message: 'No content received from Test', retryable: true })
  })

  it.each([
    ['empty output', ''],
    ['only page markers', `{0}${'-'.repeat(48)}\n\n{1}${'-'.repeat(48)}\n`],
  ])('reports a blank PDF: %s', async (_name, markdown) => {
    poll.mockResolvedValue(complete(markdown))
    expect(await run({}, { ...options, paginate: true, pageFormat: 'with_numbers' })).toMatchObject({ message: NO_TEXT_FOUND_ERROR, retryable: false })
  })

  it('times out after the polling time limit', async () => {
    poll.mockResolvedValue(processing)
    expect(await run()).toMatchObject({ message: 'Conversion timeout. Please try again.', retryable: false })

    const fast = POLLING.FAST_PHASE_MS / POLLING.INTERVAL_MS
    const slow = (POLLING.TIMEOUT_DURATION_MS - POLLING.FAST_PHASE_MS) / POLLING.SLOW_INTERVAL_MS
    expect(poll.mock.calls.length).toBeGreaterThan(fast + slow - 5)
    expect(poll.mock.calls.length).toBeLessThan(fast + slow + 5)
  })
})

describe('cancellation', () => {
  const cancelled = { message: CANCELLED_ERROR, retryable: false }

  it('does not upload if already cancelled', async () => {
    expect(await run({ signal: AbortSignal.abort() })).toMatchObject(cancelled)
    expect(submit).not.toHaveBeenCalled()
  })

  it('reports a cancelled upload, whatever error the abort caused', async () => {
    const controller = new AbortController()
    submit.mockImplementation(async () => {
      controller.abort()
      throw new Error('Unable to reach the service')
    })
    expect(await run({ signal: controller.signal })).toMatchObject(cancelled)
  })

  it.each([
    ['a check returns', async () => processing],
    ['a check fails', async () => { throw new Error('aborted') }],
  ])('stops the job when cancelled while %s', async (_name, outcome) => {
    const controller = new AbortController()
    poll.mockImplementation(() => {
      controller.abort()
      return outcome()
    })
    expect(await run({ signal: controller.signal })).toMatchObject(cancelled)
    expect(poll).toHaveBeenCalledTimes(1)
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it('stops a job that was submitted while being cancelled, without checking it', async () => {
    const controller = new AbortController()
    submit.mockImplementation(async () => {
      controller.abort()
      return { url: 'u', poll, cancel }
    })
    expect(await run({ signal: controller.signal })).toMatchObject(cancelled)
    expect(poll).not.toHaveBeenCalled()
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the initial delay', () => { service.initialDelayMs = 1000 }],
    ['the wait between checks', () => { poll.mockResolvedValue(processing) }],
    ['the wait after a failed check', () => { poll.mockRejectedValue(new Error('blip')) }],
    ['a rate limit wait', () => { poll.mockRejectedValue(new ConversionError('slow down', { status: 429 })) }],
  ])('ends at once during %s', async (_name, arrange) => {
    arrange()
    const controller = new AbortController()
    const outcome = convertFile({ file }, service, options, { signal: controller.signal }).catch(error => error)
    await vi.advanceTimersByTimeAsync(0)
    controller.abort()
    // No timers are advanced from here on
    expect(await outcome).toMatchObject(cancelled)
  })

  it('works with a service that cannot cancel', async () => {
    const controller = new AbortController()
    submit.mockResolvedValue({ url: 'u', poll })
    poll.mockImplementation(async () => {
      controller.abort()
      return processing
    })
    expect(await run({ signal: controller.signal })).toMatchObject(cancelled)
  })
})
