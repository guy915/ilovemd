/** Datalab (paid mode): direct file uploads and job polling. */
import { API_ENDPOINTS, MARKER_CONFIG } from '@/lib/marker/config'
import { typeOfName } from '@/lib/marker/fileTypes'
import { parsePageRange } from '@/lib/marker/pageRange'
import type { MarkerOptions, MarkerPollResponse, MarkerStatus } from '@/lib/marker/types'
import { ApiError } from './http'
import { textField } from './submission'
import {
  bodyKeys,
  fetchUpstream,
  fetchWithTimeout,
  getUpstreamErrorMessage,
  isValidMarkerPollResponse,
  malformedResponse,
  readJson,
  SERVICES,
} from './upstream'

/** Reference returned by Datalab's file upload API, e.g. "datalab://file-abc123" */
const DATALAB_FILE_REFERENCE_REGEX = /^datalab:\/\/file-[A-Za-z0-9_-]+$/

/** Largest result returned in one poll response (the platform caps responses at ~4.5 MB) */
const MAX_INLINE_RESULT_BYTES = 3.5 * 1024 * 1024
/** Characters per markdown part when a result is fetched in parts (<= 3 MB as UTF-8) */
const MARKDOWN_PART_CHARS = 1_000_000

/** The file the browser uploaded straight to Datalab storage, sent in place of the PDF */
export function readFileReference(form: FormData): { reference: string; fileId: string } {
  const reference = textField(form, 'fileReference')
  const fileId = textField(form, 'fileId')
  if (!reference) throw new ApiError(400, 'No file provided')
  if (!DATALAB_FILE_REFERENCE_REGEX.test(reference) || !fileId || !/^\d+$/.test(fileId)) {
    throw new ApiError(400, 'Invalid uploaded file reference')
  }
  return { reference, fileId }
}

/**
 * The form for POST {datalab}/convert; `source` is the PDF or a file reference.
 * Datalab's price depends on `mode`, and the user pays it (DATALAB_MODES in lib/marker/config).
 * That API has no use_llm: its modes replace it.
 */
export function buildDatalabForm(source: File | string, options: MarkerOptions): FormData {
  const form = new FormData()
  if (typeof source === 'string') form.append('file_url', source)
  else form.append('file', source)
  form.append('mode', options.datalab_mode)
  form.append('output_format', options.output_format)
  const pages = parsePageRange(options.page_range)
  if (pages.ok && pages.value) form.append('page_range', pages.value)
  form.append('paginate', String(options.paginate))
  form.append('disable_image_extraction', String(options.disable_image_extraction))
  // Datalab writes image captions unless told not to
  form.append('disable_image_captions', String(!options.describe_images))
  if (options.keep_headers_footers) {
    form.append(
      'additional_config',
      JSON.stringify({ keep_pageheader_in_output: true, keep_pagefooter_in_output: true })
    )
  }
  return form
}

/** A failed call to the files API. Server errors become 502. */
function filesApiError(status: number, data: unknown, fallback: string): ApiError {
  const { error, detail } = (data ?? {}) as { error?: unknown; detail?: unknown }
  const message =
    (typeof error === 'string' && error) || (typeof detail === 'string' && detail) || `${fallback} (${status})`
  return new ApiError(
    status >= 500 ? 502 : status,
    message,
    { httpStatus: status },
    { status, keys: bodyKeys(data) },
    `${fallback} (${status})`
  )
}

/** Confirm a file the browser uploaded directly to Datalab storage */
export async function confirmUpload(fileId: string, apiKey: string): Promise<void> {
  const response = await fetchUpstream(
    `${API_ENDPOINTS.DATALAB_FILES}/${encodeURIComponent(fileId)}/confirm`,
    { method: 'GET', headers: { 'X-Api-Key': apiKey } },
    MARKER_CONFIG.TIMEOUTS.SUBMIT_REQUEST_MS
  )
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw filesApiError(response.status, data, 'Failed to confirm file upload')
  }
}

/** Get a presigned URL the browser can upload a PDF or picture to */
export async function requestUploadUrl(filename: string, apiKey: string) {
  const response = await fetchUpstream(
    `${API_ENDPOINTS.DATALAB_FILES}/upload`,
    {
      method: 'POST',
      headers: { 'X-Api-Key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, content_type: typeOfName(filename) }),
    },
    MARKER_CONFIG.TIMEOUTS.SUBMIT_REQUEST_MS
  )
  const data: Record<string, unknown> | null = await response.json().catch(() => null)
  if (!response.ok) throw filesApiError(response.status, data, 'Failed to prepare upload')

  const { upload_url, file_id, reference } = data ?? {}
  if (
    typeof upload_url !== 'string' || !upload_url.startsWith('https://') ||
    (typeof file_id !== 'number' && typeof file_id !== 'string') ||
    typeof reference !== 'string'
  ) {
    throw new ApiError(502, SERVICES.datalab.malformed, undefined, { keys: bodyKeys(data) })
  }
  return { upload_url, file_id: String(file_id), reference }
}

/** Only poll datalab.to's API over HTTPS (prevents SSRF) */
function assertCheckUrl(checkUrl: string): void {
  let url: URL
  try {
    url = new URL(checkUrl)
  } catch {
    throw new ApiError(400, 'Invalid check URL format')
  }
  // Exact match or a proper subdomain, so that e.g. "evil-datalab.to" doesn't pass
  if (url.hostname !== 'datalab.to' && !url.hostname.endsWith('.datalab.to')) {
    console.warn('SSRF attempt detected:', { hostname: url.hostname })
    throw new ApiError(400, 'Invalid check URL domain')
  }
  if (url.protocol !== 'https:') throw new ApiError(400, 'Invalid checkUrl: must use HTTPS')
  if (url.username || url.password || url.port || !url.pathname.startsWith('/api/')) {
    throw new ApiError(400, 'Invalid check URL')
  }
}

/** Fetch the current state of a job */
export async function pollJob(checkUrl: string, apiKey: string) {
  assertCheckUrl(checkUrl)
  const response = await fetchUpstream(
    checkUrl,
    // Not followed: fetch would send the API key header on to wherever the redirect points
    { method: 'GET', headers: { 'X-Api-Key': apiKey }, redirect: 'manual' },
    MARKER_CONFIG.TIMEOUTS.POLL_REQUEST_MS
  )
  if (response.status >= 300 && response.status < 400) {
    throw new ApiError(
      502,
      'The Marker API redirected the status check, which is not followed to protect your API key.',
      { httpStatus: response.status },
      { status: response.status }
    )
  }
  const data = await readJson(response, 'Received invalid response from Marker API during status check.')
  if (!response.ok) {
    const { status, statusText } = response
    throw new ApiError(
      status,
      getUpstreamErrorMessage(data) || 'Failed to check status',
      undefined,
      { status, statusText, keys: bodyKeys(data) },
      'Failed to check status'
    )
  }
  if (!isValidMarkerPollResponse(data)) {
    throw malformedResponse('Received malformed response from Marker API during status check', data)
  }
  const { result_url } = data as { result_url?: unknown }
  if (data.status !== 'complete' || typeof result_url !== 'string') return data

  // What the poll response says wins: billing and quality fields can be newer than the stored result
  const current = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== null))
  return { ...(await downloadResult(result_url)), ...current } as typeof data
}

/** A public host name over HTTPS: no IP address, localhost or internal single-label name */
function isPublicHttpsUrl(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  const host = url.hostname.replace(/\.$/, '')
  return (
    url.protocol === 'https:' &&
    host.includes('.') &&
    !host.endsWith('.localhost') &&
    !host.startsWith('[') && // IPv6
    !/^[\d.]+$/.test(host) // IPv4, which URL always writes in this form
  )
}

/**
 * Some accounts (EU data residency) get the result as a signed URL instead of inline.
 * The URL authorizes itself, so the API key is not sent. It is kept out of logs and errors.
 */
async function downloadResult(resultUrl: string): Promise<object> {
  const failed = (reason: unknown) =>
    new ApiError(502, 'Failed to download the result from Marker API', undefined, { reason })

  if (!isPublicHttpsUrl(resultUrl)) throw failed('refused result URL')
  let data: unknown
  try {
    const response = await fetchWithTimeout(
      resultUrl,
      { method: 'GET', redirect: 'error' },
      MARKER_CONFIG.TIMEOUTS.POLL_REQUEST_MS
    )
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    data = await response.json()
  } catch (error) {
    throw failed(String(error).replaceAll(resultUrl, '[result URL]'))
  }
  if (!data || typeof data !== 'object') throw failed('not a JSON object')
  return data
}

/** What to tell the user when Datalab could not read some pages (`metadata.failed_pages`, 0-based) */
function failedPagesWarning(data: unknown): string | undefined {
  const failed = (data as { metadata?: { failed_pages?: unknown } | null }).metadata?.failed_pages
  if (!Array.isArray(failed)) return undefined
  const pages = failed.filter(Number.isInteger).map((page: number) => page + 1)
  if (pages.length === 0) return undefined
  if (pages.length === 1) return `Page ${pages[0]} could not be read, so it is missing from the result.`
  const list = `${pages.slice(0, -1).join(', ')} and ${pages[pages.length - 1]}`
  return `Pages ${list} could not be read, so they are missing from the result.`
}

/** Extracted images from a Datalab result (file name -> base64 data) */
function getImages(data: unknown): Record<string, string> {
  const images = (data as { images?: unknown }).images
  if (!images || typeof images !== 'object' || Array.isArray(images)) return {}
  return Object.fromEntries(
    Object.entries(images).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '')
  )
}

/**
 * Turn a job state into our poll response. A result too large for one response is
 * summarised, and the browser then asks for it in parts (`part`, `index`, `name`).
 */
export function toPollResponse(
  data: Awaited<ReturnType<typeof pollJob>>,
  searchParams: URLSearchParams
): MarkerPollResponse {
  // Marker API reports a failed job as status "complete" (or "failed") with success: false.
  // Map that to status "error" and pass the reason through so the user sees why it failed.
  const jobFailed =
    data.status === 'failed' ||
    data.status === 'error' ||
    (data.status === 'complete' && (data as { success?: unknown }).success === false)

  const status = jobFailed ? 'error' : (data.status as MarkerStatus | undefined)
  const markdown = jobFailed ? undefined : data.markdown
  const images = status === 'complete' ? getImages(data) : {}

  const { progress_percent } = data as { progress_percent?: unknown }
  const progress = typeof progress_percent === 'number' ? progress_percent : undefined
  const warning = status === 'complete' ? failedPagesWarning(data) : undefined

  if (status === 'complete' && typeof markdown === 'string') {
    const part = searchParams.get('part')
    if (part === 'markdown') {
      const index = Number(searchParams.get('index'))
      if (!Number.isInteger(index) || index < 0 || index * MARKDOWN_PART_CHARS >= Math.max(markdown.length, 1)) {
        throw new ApiError(400, 'Invalid markdown part')
      }
      return {
        success: true,
        status,
        markdown: markdown.slice(index * MARKDOWN_PART_CHARS, (index + 1) * MARKDOWN_PART_CHARS),
      }
    }
    if (part === 'image') {
      const name = searchParams.get('name') ?? ''
      if (!Object.prototype.hasOwnProperty.call(images, name)) throw new ApiError(404, 'Image not found')
      return { success: true, status, images: { [name]: images[name] } }
    }
    if (part) throw new ApiError(400, 'Invalid part')

    // Up to 3 bytes per character once encoded as UTF-8
    const imageBytes = Object.values(images).reduce((sum, value) => sum + value.length, 0)
    if (markdown.length * 3 + imageBytes > MAX_INLINE_RESULT_BYTES) {
      return {
        success: true,
        status,
        markdownParts: Math.max(1, Math.ceil(markdown.length / MARKDOWN_PART_CHARS)),
        imageNames: Object.keys(images),
        progress,
        warning,
      }
    }
  }

  return {
    success: true,
    status,
    markdown,
    ...(Object.keys(images).length > 0 ? { images } : {}),
    progress,
    warning,
    ...(jobFailed && data.error ? { error: data.error } : {}),
  }
}
