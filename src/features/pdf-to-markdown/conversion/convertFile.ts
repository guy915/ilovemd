import { formatFileSize } from '@/lib/format'
import { MARKER_CONFIG, PDF_LIMITS } from '@/lib/marker/config'
import { isPictureName, readFileType } from '@/lib/marker/fileTypes'
import type { MarkerOptions, MarkerPollResponse } from '@/lib/marker/types'
import { isOffline, untilOnline } from './connection'
import { CANCELLED_ERROR, ConversionError, DAMAGED_PDF_ERROR, DAMAGED_PICTURE_ERROR, isTemporaryStatus, jobError, NO_TEXT_FOUND_ERROR } from './errors'
import { decodeImages } from './images'
import { removeImageLinks } from './conversionZip'
import { cleanupPdfMarkdown } from './markdownUtils'
import { sleep } from './sleep'
import type { ConversionJob, ConversionService, ConvertedPdf } from './types'

/** Status checks may fail this long, and at least this often in a row, before we give up on them */
export const POLL_FAILURE_MS = 3 * 60_000
export const MAX_POLL_FAILURES = 6
/** Limit for one status check. Doubles after each failure: a big result on a slow line needs longer. */
export const POLL_TIMEOUT_MS = 60_000
/** Time to send a file: enough for a cold start, plus a slow upload */
const SUBMIT_TIMEOUT_MS = 6 * 60_000
const SLOWEST_UPLOAD_BYTES_PER_MS = 50

/** What to convert: a file, or a job that already has it */
export type ConversionSource = { file: File } | { jobUrl: string }

export interface ConversionEvents {
  signal?: AbortSignal
  /** The service has the file */
  onAccepted?: (jobUrl: string) => void
  /** Whether the last request got through */
  onConnection?: (connected: boolean) => void
}

/** Convert one PDF or picture. Throws ConversionError if it fails or is cancelled. */
export async function convertFile(
  source: ConversionSource,
  service: ConversionService,
  options: MarkerOptions,
  { signal, onAccepted, onConnection }: ConversionEvents = {}
): Promise<ConvertedPdf> {
  let job: ConversionJob | undefined
  try {
    signal?.throwIfAborted()
    if ('file' in source) {
      await checkFile(source.file)
      // The page range is for the PDFs of the same batch
      const pages = isPictureName(source.file.name) ? '' : options.page_range
      job = await submit(source.file, service, { ...options, page_range: pages }, signal)
      onConnection?.(true)
    } else {
      job = service.resume(source.jobUrl)
    }
    onAccepted?.(job.url)

    const isNew = 'file' in source
    const response = await waitForResult(job, service, isNew ? service.initialDelayMs : 0, onConnection, signal)
    return readResult(response, service, options)
  } catch (error) {
    // Whatever the abort broke along the way, the user only needs to hear that it was cancelled
    if (signal?.aborted) {
      // Best effort, so the job doesn't keep using GPU time for a result nobody will read
      job?.cancel?.().catch(() => {})
      throw new ConversionError(CANCELLED_ERROR, { retryable: false })
    }
    if (error instanceof ConversionError && error.message) throw error
    throw new ConversionError(
      (error instanceof Error && error.message) ||
        `An error occurred during ${service.name.toLowerCase()} conversion`
    )
  }
}

/** Find what would fail anyway, before an upload uses up time and the visitor's hourly limit */
async function checkFile(file: File): Promise<void> {
  if (file.size === 0) throw new ConversionError('This file is empty.', { badFile: true })
  if (file.size > PDF_LIMITS.MAX_FILE_SIZE) {
    throw new ConversionError(`This file is larger than ${formatFileSize(PDF_LIMITS.MAX_FILE_SIZE)}.`, { badFile: true })
  }
  let type: string | null
  try {
    type = await readFileType(file)
  } catch {
    throw new ConversionError('This file could not be read. It may have been moved, changed or deleted. Select it again.', {
      badFile: true,
    })
  }
  if (!type) throw new ConversionError(isPictureName(file.name) ? DAMAGED_PICTURE_ERROR : DAMAGED_PDF_ERROR, { badFile: true })
}

async function submit(
  file: File,
  service: ConversionService,
  options: MarkerOptions,
  signal?: AbortSignal
): Promise<ConversionJob> {
  let submitted: Promise<ConversionJob> | undefined
  try {
    return await withTimeout(
      SUBMIT_TIMEOUT_MS + file.size / SLOWEST_UPLOAD_BYTES_PER_MS,
      'Sending the file took too long.',
      signal,
      limited => (submitted = service.submit(file, options, limited))
    )
  } catch (error) {
    // The service may accept the file after we stopped waiting. Nobody will read that result.
    submitted?.then(job => job.cancel?.()).catch(() => {})
    throw error
  }
}

/** Run a request with a time limit. Also ends when the signal aborts, whatever the request does. */
async function withTimeout<T>(
  ms: number,
  message: string,
  signal: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController()
  let stop: (reason: unknown) => void = () => {}
  const stopped = new Promise<never>((_, reject) => {
    stop = reason => {
      reject(reason)
      controller.abort(reason)
    }
  })
  const onAbort = () => stop(signal?.reason)
  signal?.addEventListener('abort', onAbort)
  const timer = setTimeout(() => stop(new ConversionError(message)), ms)
  try {
    return await Promise.race([run(controller.signal), stopped])
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/** Check the job until it completes */
async function waitForResult(
  job: ConversionJob,
  service: ConversionService,
  initialDelayMs: number,
  onConnection?: (connected: boolean) => void,
  signal?: AbortSignal
): Promise<MarkerPollResponse> {
  const { POLLING } = MARKER_CONFIG
  const startTime = Date.now()
  let failures = 0
  let failingSince = 0

  // Poll quickly at first, then less often, so long jobs (and big batches) don't flood the API
  const nextDelay = (): number => {
    const elapsed = Date.now() - startTime
    if (service.quickChecks && elapsed < service.quickChecks.phaseMs) return service.quickChecks.intervalMs
    return elapsed < POLLING.FAST_PHASE_MS ? POLLING.INTERVAL_MS : POLLING.SLOW_INTERVAL_MS
  }

  if (initialDelayMs > 0) await sleep(initialDelayMs, signal)

  while (true) {
    signal?.throwIfAborted()
    // Read before the check: after hours asleep, a laptop must still ask once
    const outOfTime = Date.now() - startTime > POLLING.TIMEOUT_DURATION_MS
    let delay = nextDelay()

    let response: MarkerPollResponse | undefined
    try {
      response = await withTimeout(
        POLL_TIMEOUT_MS * 2 ** Math.min(failures, 4),
        'The status check took too long.',
        signal,
        limited => job.poll(limited)
      )
      failures = 0
      onConnection?.(true)
    } catch (error) {
      signal?.throwIfAborted()
      const { status, network } = error instanceof ConversionError ? error.details : {}
      if (status === 429) {
        // Rate limited: wait longer, but don't count it as a failure
        delay = POLLING.RATE_LIMIT_DELAY_MS
      } else if (status && !isTemporaryStatus(status)) {
        // The service answers and says no. Asking again gives the same answer.
        throw new ConversionError((error as Error).message, { status, retryable: false })
      } else {
        // A lost connection should not throw away a conversion that goes on without us
        if (failures++ === 0) failingSince = Date.now()
        if (network) onConnection?.(false)
        if (isOffline()) {
          await untilOnline(signal)
          failures = 0
        } else if (failures >= MAX_POLL_FAILURES && Date.now() - failingSince >= POLL_FAILURE_MS) {
          throw new ConversionError(
            `${(error as Error).message} The conversion may still be running: retry to look for the result.`,
            { retryable: false, jobKept: true, network }
          )
        }
      }
    }

    if (response?.status === 'complete') return response
    if (response?.status === 'error') throw jobError(service.name, response.error)
    if (outOfTime) throw new ConversionError('Conversion timeout. Please try again.', { retryable: false })
    await sleep(delay, signal)
  }
}

function readResult(
  { markdown, images, warning }: MarkerPollResponse,
  service: ConversionService,
  options: MarkerOptions
): ConvertedPdf {
  if (typeof markdown !== 'string') throw new ConversionError(`No content received from ${service.name}`)
  // A blank PDF gives no text at all, or nothing but page markers
  if (!cleanupPdfMarkdown(markdown)) throw new ConversionError(NO_TEXT_FOUND_ERROR, { badFile: true })

  const decoded = decodeImages(images)
  const broken = decoded.broken.length
  const warnings = [
    warning,
    broken > 0 && `${broken} image${broken === 1 ? ' could not be read and was' : 's could not be read and were'} left out.`,
  ].filter(text => !!text)
  return {
    markdown: cleanupPdfMarkdown(removeImageLinks(markdown, decoded.broken), options.paginate ? options.pageFormat || 'separators_only' : 'none'),
    images: decoded.images,
    ...(warnings.length > 0 ? { warning: warnings.join(' ') } : {}),
  }
}
