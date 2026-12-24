/**
 * Paid mode: the Datalab Convert API, through our API routes.
 *
 * Files larger than the hosting platform's request limit are uploaded straight from the
 * browser to Datalab storage with a presigned URL; only small requests go through us.
 */

import { API_ENDPOINTS, MARKER_CONFIG, PDF_LIMITS } from '@/lib/marker/config'
import { typeOfName } from '@/lib/marker/fileTypes'
import type {
  MarkerPollResponse,
  MarkerSubmitResponse,
  MarkerUploadUrlResponse,
} from '@/lib/marker/types'
import { ConversionError, requestError, send, submitError, type Rejection } from '../errors'
import type { ConversionJob, ConversionService } from '../types'

const NAME = 'API'

export function createDatalabService(apiKey: string): ConversionService {
  return {
    mode: 'paid',
    name: NAME,
    initialDelayMs: 0,
    batch: {
      maxConcurrent: MARKER_CONFIG.BATCH.MAX_CONCURRENT,
      maxRetries: MARKER_CONFIG.BATCH.MAX_RETRIES,
    },
    async submit(file, options, signal) {
      const form = file.size <= PDF_LIMITS.MAX_PROXY_UPLOAD_SIZE
        ? fileForm(file, apiKey)
        : await uploadToStorage(file, apiKey, signal)
      form.append('options', JSON.stringify(options))
      return createJob(await startConversion(form, signal), apiKey)
    },
    resume: url => createJob(url, apiKey),
  }
}

/** A rejected key (or an unpaid account) fails every file. A rate limit passes within seconds. */
function classifyRejection({ status, retryAfterMs }: Rejection) {
  if (status === 401 || status === 402 || status === 403) return { stopsRun: true }
  return status === 429 ? { retryAfterMs: retryAfterMs ?? MARKER_CONFIG.POLLING.RATE_LIMIT_DELAY_MS } : {}
}

function fileForm(file: File, apiKey: string): FormData {
  const form = new FormData()
  form.append('file', file)
  form.append('apiKey', apiKey)
  return form
}

/** Upload a large file directly to Datalab storage, and return the form that refers to it */
async function uploadToStorage(file: File, apiKey: string, signal?: AbortSignal): Promise<FormData> {
  const response = await send('The file could not be sent', API_ENDPOINTS.MARKER_UPLOAD_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey, filename: file.name, size: file.size }),
    signal,
  })
  if (!response.ok) throw await submitError('API request failed', response, classifyRejection)

  const upload = await response.json() as MarkerUploadUrlResponse
  if (!upload.success || !upload.upload_url || !upload.file_id || !upload.reference) {
    throw new ConversionError(upload.error || 'Failed to prepare upload')
  }

  const stored = await send('Failed to upload the file to Marker storage', upload.upload_url, {
    method: 'PUT',
    headers: { 'Content-Type': typeOfName(file.name) },
    body: file,
    signal,
  })
  if (!stored.ok) {
    throw new ConversionError(`Failed to upload the file to Marker storage: ${stored.status}`, {
      status: stored.status,
    })
  }

  const form = new FormData()
  form.append('fileReference', upload.reference)
  form.append('fileId', upload.file_id)
  form.append('apiKey', apiKey)
  return form
}

/** Returns the job's status URL */
async function startConversion(form: FormData, signal?: AbortSignal): Promise<string> {
  const response = await send('The file could not be sent', API_ENDPOINTS.MARKER, { method: 'POST', body: form, signal })
  if (!response.ok) throw await submitError('API request failed', response, classifyRejection)

  const data = await response.json() as MarkerSubmitResponse
  if (!data.success) throw new ConversionError(data.error || 'API request failed')
  if (!data.request_check_url) throw new ConversionError(`No status check URL returned from ${NAME}`)
  return data.request_check_url
}

// No cancel: Datalab has no endpoint for it (checked in their OpenAPI spec on 2026-12-22)
function createJob(checkUrl: string, apiKey: string): ConversionJob {
  async function getStatus(extraQuery: string, signal?: AbortSignal): Promise<MarkerPollResponse> {
    const response = await send(
      'Polling failed',
      `${API_ENDPOINTS.MARKER}?checkUrl=${encodeURIComponent(checkUrl)}${extraQuery}`,
      { headers: { 'x-api-key': apiKey }, signal }
    )
    if (!response.ok) throw await requestError('Polling failed', response)

    const data = await response.json() as MarkerPollResponse
    if (!data.success) throw new ConversionError(data.error || 'Polling failed')
    return data
  }

  // Kept between status checks, so that one failed part doesn't start the download over
  const parts: string[] = []
  const images: Record<string, string> = {}

  return {
    url: checkUrl,
    async poll(signal) {
      const data = await getStatus('', signal)
      if (data.status !== 'complete' || !data.markdownParts) return data

      // A large result comes back in parts (the platform caps one response at ~4.5 MB)
      while (parts.length < data.markdownParts) {
        const part = await getStatus(`&part=markdown&index=${parts.length}`, signal)
        parts.push(part.markdown ?? '')
      }
      for (const name of data.imageNames ?? []) {
        if (name in images) continue
        const part = await getStatus(`&part=image&name=${encodeURIComponent(name)}`, signal)
        if (part.images?.[name]) images[name] = part.images[name]
      }
      return {
        success: true,
        status: 'complete',
        markdown: parts.join(''),
        ...(data.warning ? { warning: data.warning } : {}),
        ...(Object.keys(images).length > 0 ? { images } : {}),
      }
    },
  }
}
