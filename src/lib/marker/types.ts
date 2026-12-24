/**
 * The conversion contract shared by the browser client (features/pdf-to-markdown)
 * and the API routes (server/marker).
 */

/**
 * Marker API submission response (POST /api/marker)
 */
export interface MarkerSubmitResponse {
  success: boolean
  /** Request ID for tracking */
  request_id?: string
  /** URL to poll for status updates */
  request_check_url?: string
  /** Error message if submission failed */
  error?: string
  /** Additional error details */
  details?: Record<string, unknown>
}

/**
 * Presigned upload URL response (POST /api/marker/upload-url)
 */
export interface MarkerUploadUrlResponse {
  success: boolean
  /** Presigned URL the browser PUTs the PDF to */
  upload_url?: string
  /** Datalab file ID, used to confirm the upload */
  file_id?: string
  /** File reference passed to Marker as file_url, e.g. "datalab://file-abc123" */
  reference?: string
  /** Error message if the request failed */
  error?: string
  /** Additional error details */
  details?: Record<string, unknown>
}

/**
 * Marker API status values during polling
 */
export type MarkerStatus = 'pending' | 'processing' | 'complete' | 'error'

/**
 * Marker API poll response (GET /api/marker)
 */
export interface MarkerPollResponse {
  success: boolean
  /** Current processing status */
  status?: MarkerStatus
  /** Converted markdown content (when status is 'complete') */
  markdown?: string
  /** Extracted images (file name -> base64 data), when status is 'complete' */
  images?: Record<string, string>
  /**
   * Paid mode: the result was too large for one response. The markdown is split into
   * this many parts, fetched separately along with `imageNames`.
   */
  markdownParts?: number
  /** Paid mode: names of images to fetch separately (see markdownParts) */
  imageNames?: string[]
  /** What the user should know about an incomplete result, such as pages that could not be read */
  warning?: string
  /** Error message if processing failed */
  error?: string
  /** Processing progress percentage (0-100) */
  progress?: number
  /**
   * Additional structured error details.
   * Populated when an error occurs (i.e., when `error` is set or `success` is false).
   * Contains diagnostic information such as error type, HTTP status codes, or keys from malformed responses.
   * Used for debugging and providing more informative feedback.
   * Sanitized to avoid exposing sensitive internal implementation details.
   */
  details?: Record<string, unknown>
}

/**
 * Page format options for paginated PDFs
 * - 'none': No page formatting (paginate must be false)
 * - 'separators_only': Add horizontal separators between pages
 * - 'with_numbers': Add page numbers and horizontal separators
 */
export type PageFormatOption = 'none' | 'separators_only' | 'with_numbers'

/** Datalab's quality and price tier in paid mode. DATALAB_MODES in config.ts describes each. */
export type DatalabMode = 'fast' | 'balanced' | 'accurate'

/**
 * Marker API request options
 */
export interface MarkerOptions {
  /** Output format (always markdown for now) */
  output_format: 'markdown'
  /** Pages to convert, numbered from 1 as people type them, e.g. "1-5, 8". '' means all. */
  page_range: string
  /** Add pagination markers */
  paginate: boolean
  /** Page format style (only applies when paginate is true) */
  pageFormat?: PageFormatOption
  /** Keep the text repeated at the top and bottom of pages */
  keep_headers_footers: boolean
  /** Use Gemini for better extraction (free mode only) */
  use_llm: boolean
  /** Leave out images */
  disable_image_extraction: boolean
  /** Add text descriptions of images. In free mode this needs use_llm. */
  describe_images: boolean
  /** Recheck equations with Gemini (free mode with use_llm only) */
  redo_inline_math?: boolean
  /** Paid mode only */
  datalab_mode: DatalabMode
}

/**
 * Conversion result from PDF to Markdown
 */
export interface ConversionResult {
  /** Whether conversion succeeded */
  success: boolean
  /** Converted markdown content (when successful) */
  markdown?: string
  /** Extracted images (file name -> base64 data) referenced by the markdown */
  images?: Record<string, string>
  /** What is not perfect about the result (when successful) */
  warning?: string
  /** Error message (when failed) */
  error?: string
}
