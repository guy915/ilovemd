/**
 * Free mode: our Marker deployment on Modal.
 *
 * Files larger than the hosting platform's request limit are sent straight from the
 * browser to Modal (which allows cross-origin requests). Status is always checked there
 * directly, since a result with images can exceed the response limit.
 */

import { API_ENDPOINTS, MARKER_CONFIG, NO_CONVERTER_ERROR, PDF_LIMITS } from '@/lib/marker/config'
import { buildModalForm, resolveModalStatusUrl } from '@/lib/marker/modalRequest'
import type { MarkerOptions, MarkerPollResponse, MarkerSubmitResponse } from '@/lib/marker/types'
import { ConversionError, requestError, send, submitError, type Rejection } from '../errors'
import type { ConversionJob, ConversionService } from '../types'

/** How long a new job may be missing on Modal before it is reported as lost */
export const JOB_VISIBLE_GRACE_MS = 60000

const NAME = 'Modal'
const INVALID_RESPONSE_ERROR = 'Invalid response from the free conversion service'

export function createModalService(geminiApiKey: string | null): ConversionService {
  return {
    mode: 'free',
    name: NAME,
    initialDelayMs: MARKER_CONFIG.POLLING.INITIAL_DELAY_MS,
    quickChecks: {
      intervalMs: MARKER_CONFIG.POLLING.FREE_INTERVAL_MS,
      phaseMs: MARKER_CONFIG.POLLING.FREE_INTERVAL_PHASE_MS,
    },
    batch: {
      // They share the GPUs, so more files at once would not be faster
      maxConcurrent: 16,
      maxRetries: MARKER_CONFIG.BATCH.MAX_RETRIES,
    },
    async submit(file, options, signal) {
      if (!API_ENDPOINTS.CONVERTER) throw new ConversionError(NO_CONVERTER_ERROR, { stopsRun: true })
      const checkUrl = file.size > PDF_LIMITS.MAX_PROXY_UPLOAD_SIZE
        ? await submitDirect(file, options, geminiApiKey, signal)
        : await submitViaServer(file, options, geminiApiKey)
      return createJob(checkUrl, Date.now())
    },
    resume: url => createJob(url, 0),
  }
}

/** A second start within this time is of little use, and each visitor gets only 10 an hour */
const AWAKE_MS = 10 * 60_000
let wokenAt = -Infinity

/**
 * Start the converter's web server and GPU while the visitor chooses the options, so that the first
 * conversion doesn't wait for them. The GPU stops again after 20 seconds without work.
 */
export async function wakeFreeConverter(): Promise<void> {
  if (!API_ENDPOINTS.CONVERTER || Date.now() - wokenAt < AWAKE_MS) return
  wokenAt = Date.now()
  try {
    const form = new FormData()
    const token = await getUploadToken()
    if (token) form.append('token', token)
    await fetch(`${API_ENDPOINTS.CONVERTER}/start-gpu`, { method: 'POST', body: form })
  } catch {
    // The conversion itself will say what is wrong
  }
}

const HOUR_MS = 3600_000

/**
 * The hourly limit says when it ends. The other limits (per day, total time) don't: they last
 * too long to wait for.
 */
function classifyRejection({ status, reason, fromService, retryAfterMs }: Rejection) {
  // The access token was too old or already used. The next attempt gets a new one.
  if (status === 401) return { retryable: true }
  if (status !== 429) return {}
  if (retryAfterMs) return { retryAfterMs }
  // Converters deployed before `retry_after` only say it in words. The limit is per clock hour.
  if (/in an hour/i.test(reason)) return { retryAfterMs: HOUR_MS - (Date.now() % HOUR_MS) }
  return fromService ? { stopsRun: true } : { retryAfterMs: MARKER_CONFIG.POLLING.RATE_LIMIT_DELAY_MS }
}

/**
 * Returns the job's status URL. Takes no signal: stopping the request would not stop a job that
 * was just accepted, so the caller waits for the job in the background and cancels it.
 */
async function submitViaServer(
  file: File,
  options: MarkerOptions,
  geminiApiKey: string | null
): Promise<string> {
  const form = new FormData()
  form.append('file', file)
  if (geminiApiKey) form.append('geminiApiKey', geminiApiKey)
  form.append('options', JSON.stringify(options))

  const response = await send('The file could not be sent', API_ENDPOINTS.MARKER_LOCAL, { method: 'POST', body: form })
  if (!response.ok) throw await submitError('Conversion request failed', response, classifyRejection)

  const data = await response.json() as MarkerSubmitResponse
  if (!data.success) throw new ConversionError(data.error || 'Conversion request failed')
  if (!data.request_check_url) throw new ConversionError(`No status check URL returned from ${NAME}`)
  return data.request_check_url
}

/** Send the file straight to Modal, bypassing our API route. Returns the job's status URL. */
async function submitDirect(
  file: File,
  options: MarkerOptions,
  geminiApiKey: string | null,
  signal?: AbortSignal
): Promise<string> {
  if (options.use_llm && !geminiApiKey?.trim()) {
    throw new ConversionError('Gemini API key is required when using LLM enhancement in free mode', { stopsRun: true })
  }

  const form = buildModalForm({ file, options, geminiApiKey, token: await getUploadToken(signal) })

  const response = await send('Unable to reach the free conversion service', `${API_ENDPOINTS.CONVERTER}/marker`, {
    method: 'POST',
    body: form,
    signal,
  })
  if (!response.ok) throw await submitError('Conversion request failed', response, classifyRejection)

  const data = await response.json() as { request_id?: string; request_check_url?: string; error?: string }
  if (!data.request_id || !data.request_check_url) {
    throw new ConversionError(data.error || INVALID_RESPONSE_ERROR)
  }
  return resolveModalStatusUrl(data.request_check_url)
}

/**
 * A short-lived token from our server. Modal rejects direct uploads without one, which
 * stops others from using the free GPU.
 */
async function getUploadToken(signal?: AbortSignal): Promise<string | null> {
  const response = await send('Unable to prepare the upload', API_ENDPOINTS.MARKER_TOKEN, { method: 'POST', signal })
  if (!response.ok) throw await requestError('Unable to prepare the upload', response)

  const data = await response.json() as { token?: string | null }
  return data.token ?? null
}

function createJob(checkUrl: string, submittedAt: number): ConversionJob {
  // Security: only ever talk to our own Modal app, whatever the submit response says
  if (!API_ENDPOINTS.CONVERTER || !checkUrl.startsWith(`${API_ENDPOINTS.CONVERTER}/status/`)) {
    throw new ConversionError('Invalid status URL from the free conversion service')
  }

  return {
    url: checkUrl,
    async poll(signal) {
      const response = await send('Polling failed', checkUrl, signal ? { signal } : undefined)

      // A new job may not be visible yet. After the grace period it is gone
      // (for example, the service restarted).
      if (response.status === 404) {
        return Date.now() - submittedAt < JOB_VISIBLE_GRACE_MS
          ? { success: true, status: 'processing' }
          : { success: true, status: 'error', error: 'The conversion job was lost. Please try again.' }
      }
      if (!response.ok) throw await requestError('Polling failed', response)

      const data = await response.json() as Omit<MarkerPollResponse, 'success'>
      return {
        success: true,
        status: data.status,
        markdown: data.markdown,
        progress: data.progress,
        ...(data.images && typeof data.images === 'object' ? { images: data.images } : {}),
        ...(typeof data.warning === 'string' && data.warning ? { warning: data.warning } : {}),
        ...(data.status === 'error' && data.error ? { error: data.error } : {}),
      }
    },

    async cancel() {
      const cancelUrl = checkUrl.replace(/\/status\/([^/?#]+)$/, '/cancel/$1')
      if (cancelUrl === checkUrl) return
      // keepalive: the request must survive when the user cancels by closing the page
      await fetch(cancelUrl, { method: 'POST', keepalive: true })
    },
  }
}
