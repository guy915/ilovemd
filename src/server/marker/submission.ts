/** Reading and validating what the browser sends. */
import { NextRequest } from 'next/server'
import { formatBytesToMB } from '@/lib/format'
import { isDatalabMode, MARKER_CONFIG, PDF_LIMITS } from '@/lib/marker/config'
import { parsePageRange } from '@/lib/marker/pageRange'
import { isConvertibleName, isPictureName, readFileType } from '@/lib/marker/fileTypes'
import type { MarkerOptions } from '@/lib/marker/types'
import { ApiError } from './http'

/** Smallest file that can plausibly be a PDF */
const MIN_PDF_SIZE = 100

const BOOLEAN_OPTIONS = [
  'paginate',
  'keep_headers_footers',
  'use_llm',
  'disable_image_extraction',
  'describe_images',
  'redo_inline_math',
] as const

export async function readForm(request: NextRequest): Promise<FormData> {
  try {
    return await request.formData()
  } catch (error) {
    throw new ApiError(
      400,
      'Invalid request format. Failed to parse multipart form data.',
      { errorType: 'FORM_PARSE_ERROR' },
      error
    )
  }
}

/** A text field, or null when it is missing or was sent as a file. */
export function textField(form: FormData, name: string): string | null {
  const value = form.get(name)
  return typeof value === 'string' ? value : null
}

export function requireApiKey(apiKey: string | null): string {
  if (!apiKey) throw new ApiError(400, 'API key is required')
  return apiKey
}

export function assertApiKeyFormat(apiKey: string): void {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(apiKey)) {
    throw new ApiError(400, 'Invalid API key format (must be 32-128 alphanumeric characters)')
  }
}

function assertNotEmpty(size: number): void {
  if (size <= 0) throw new ApiError(400, 'File is empty. Please upload a PDF or a picture.')
}

function assertWithinSizeLimit(size: number): void {
  if (size > PDF_LIMITS.MAX_FILE_SIZE) {
    throw new ApiError(413, `File too large (max 200MB). Your file is ${formatBytesToMB(size)}`)
  }
}

const WRONG_TYPE = 'Only PDF, PNG, JPG and WebP files are accepted'

/** Check an uploaded PDF or picture: extension, size and magic bytes. */
export async function validateFile(file: FormDataEntryValue): Promise<File> {
  if (typeof file === 'string') throw new ApiError(400, WRONG_TYPE)
  const isPicture = isPictureName(file.name)
  // Not by its MIME type: the visitor's system makes that up, and gives PDFs all sorts of types.
  // The name and the first bytes decide.
  if (!isConvertibleName(file.name)) throw new ApiError(400, WRONG_TYPE)
  assertNotEmpty(file.size)
  if (!isPicture && file.size < MIN_PDF_SIZE) throw new ApiError(400, 'File too small to be a valid PDF')
  assertWithinSizeLimit(file.size)

  let type: string | null
  try {
    type = await readFileType(file)
  } catch (error) {
    throw new ApiError(400, 'Failed to validate file format', undefined, error)
  }
  if (!type) {
    throw new ApiError(400, isPicture
      ? 'Invalid picture (file does not appear to be a PNG, JPG or WebP)'
      : 'Invalid PDF file format (file does not appear to be a PDF)')
  }
  return file.type === type ? file : new File([file], file.name, { type })
}

/** Parse the `options` field. Missing and null values use the defaults; unknown keys are ignored. */
export function parseOptions(raw: string | null): MarkerOptions {
  const options: MarkerOptions = { ...MARKER_CONFIG.DEFAULT_OPTIONS }
  if (!raw) return options

  const invalid = (message: string) =>
    new ApiError(400, 'Invalid options format', { message, raw }, { message, raw })

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw invalid(String(error))
  }
  if (parsed === null) return options
  if (typeof parsed !== 'object' || Array.isArray(parsed)) throw invalid('options must be a JSON object')
  const given = parsed as Record<string, unknown>

  for (const key of BOOLEAN_OPTIONS) {
    const value = given[key]
    if (value === undefined || value === null) continue
    if (value === true || value === 'true') options[key] = true
    else if (value === false || value === 'false') options[key] = false
    else throw invalid(`${key} must be true or false`)
  }

  const { output_format, datalab_mode, page_range } = given
  if ((output_format ?? 'markdown') !== 'markdown') throw invalid("output_format must be 'markdown'")
  if (datalab_mode !== undefined && datalab_mode !== null) {
    if (!isDatalabMode(datalab_mode)) throw invalid('datalab_mode is not supported')
    options.datalab_mode = datalab_mode
  }
  if (page_range !== undefined && page_range !== null) {
    if (typeof page_range !== 'string') throw invalid('page_range must be a string')
    const pages = parsePageRange(page_range)
    if (!pages.ok) throw new ApiError(400, pages.error, { message: pages.error, raw })
    options.page_range = page_range // as typed; converted where the job is sent
  }
  return options
}

/** Read and check the JSON body of an upload URL request: { apiKey, filename, size }. */
export async function readUploadRequest(request: NextRequest) {
  let body: { apiKey?: unknown; filename?: unknown; size?: unknown }
  try {
    body = await request.json()
  } catch {
    throw new ApiError(400, 'Invalid request format')
  }

  const apiKey = requireApiKey(typeof body.apiKey === 'string' ? body.apiKey.trim() : '')
  assertApiKeyFormat(apiKey)
  const filename = typeof body.filename === 'string' ? body.filename : ''
  if (!isConvertibleName(filename) || filename.length > 255) {
    throw new ApiError(400, WRONG_TYPE)
  }
  const size = typeof body.size === 'number' && Number.isFinite(body.size) ? body.size : 0
  assertNotEmpty(size)
  assertWithinSizeLimit(size)
  return { apiKey, filename, size }
}
