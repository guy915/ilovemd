import { API_ENDPOINTS } from './config'
import { parsePageRange } from './pageRange'
import type { MarkerOptions } from './types'

/**
 * What the free Modal converter expects and returns. A PDF reaches it two ways, through
 * /api/marker/local or straight from the browser when it is large, and both use this module.
 * The receiving side is modal-deployment/marker_backend/web.py, which is deployed separately from the
 * web app: only make changes that the deployed version already accepts.
 */

interface ModalSubmission {
  file: File
  options: MarkerOptions
  geminiApiKey: string | null
  /** Signed access token (see server/marker/modalToken.ts), or null when not configured */
  token: string | null
}

/** Build the form for POST {modal}/marker */
export function buildModalForm({ file, options, geminiApiKey, token }: ModalSubmission): FormData {
  const form = new FormData()
  form.append('file', file)
  form.append('output_format', options.output_format)
  const pages = parsePageRange(options.page_range)
  if (pages.ok && pages.value) form.append('page_range', pages.value)
  form.append('paginate', String(options.paginate))
  form.append('keep_headers_footers', String(options.keep_headers_footers))
  form.append('use_llm', String(options.use_llm))
  form.append('disable_image_extraction', String(options.disable_image_extraction))
  // These two are done by Gemini, so they mean nothing without it
  form.append('describe_images', String(options.use_llm && options.describe_images))
  form.append('redo_inline_math', String(options.use_llm && !!options.redo_inline_math))
  if (options.use_llm && geminiApiKey) {
    form.append('api_key', geminiApiKey.trim())
  }
  if (token) {
    form.append('token', token)
  }
  return form
}

/** Modal returns a relative status URL like "/status/{id}"; make it absolute */
export function resolveModalStatusUrl(checkUrl: string): string {
  return checkUrl.startsWith('http') ? checkUrl : `${API_ENDPOINTS.CONVERTER}${checkUrl}`
}
