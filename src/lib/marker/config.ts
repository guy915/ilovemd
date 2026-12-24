import { MB } from '@/lib/format'
import type { DatalabMode, MarkerOptions } from './types'

/** Shown when NEXT_PUBLIC_CONVERTER_URL is not set, for example in a new copy of the site */
export const NO_CONVERTER_ERROR = 'Free mode is not set up on this site. Please use Paid mode.'

// API endpoints
export const API_ENDPOINTS = {
  MARKER: '/api/marker',
  MARKER_LOCAL: '/api/marker/local', // Proxies to free Modal serverless function
  MARKER_EXTERNAL: 'https://www.datalab.to/api/v1/convert',
  MARKER_UPLOAD_URL: '/api/marker/upload-url', // Gets a presigned URL for direct browser upload
  MARKER_TOKEN: '/api/marker/token', // Short-lived token for direct uploads to the free Modal converter
  DATALAB_FILES: 'https://www.datalab.to/api/v1/files',
  // The converter of free mode (modal-deployment/). Empty if this copy of the site has none.
  CONVERTER: (process.env.NEXT_PUBLIC_CONVERTER_URL ?? '').trim().replace(/\/+$/, ''),
} as const

export const PDF_LIMITS = {
  /** Marker API limit per file (single and batch) */
  MAX_FILE_SIZE: 200 * MB,
  /**
   * Largest PDF sent through our own API routes. Vercel rejects request bodies over 4.5 MB,
   * so larger files are uploaded from the browser straight to the conversion service.
   */
  MAX_PROXY_UPLOAD_SIZE: 4 * MB,
} as const

/**
 * The quality tiers of paid mode. The user pays Datalab's price for the one chosen.
 * Prices from https://www.datalab.to/pricing, checked on 2026-12-22.
 */
export const DATALAB_MODES: { id: DatalabMode; name: string; description: string }[] = [
  { id: 'fast', name: 'Fast', description: 'Simple PDFs, $1.33 per 1,000 pages' },
  { id: 'balanced', name: 'Balanced', description: 'Most PDFs, $4 per 1,000 pages' },
  { id: 'accurate', name: 'Accurate', description: 'Scans and complex tables, $10 per 1,000 pages' },
]

export const isDatalabMode = (value: unknown): value is DatalabMode =>
  DATALAB_MODES.some(({ id }) => id === value)

// Marker API configuration
export const MARKER_CONFIG = {
  // Default options for PDF conversion
  DEFAULT_OPTIONS: {
    paginate: false,
    pageFormat: 'none',
    page_range: '',
    keep_headers_footers: false,
    use_llm: false,
    disable_image_extraction: false,
    describe_images: false,
    redo_inline_math: false,
    datalab_mode: 'balanced',
    output_format: 'markdown'
  } as MarkerOptions,

  // Polling configuration
  POLLING: {
    INTERVAL_MS: 2000, // Poll every 2 seconds at first
    FREE_INTERVAL_MS: 1000, // In free mode, poll faster than that: a short PDF takes only seconds
    FREE_INTERVAL_PHASE_MS: 30000, // for this long
    SLOW_INTERVAL_MS: 5000, // Then every 5 seconds (after FAST_PHASE_MS)
    FAST_PHASE_MS: 60000, // Poll quickly for the first minute
    RATE_LIMIT_DELAY_MS: 15000, // Wait this long after a 429 response
    MAX_ATTEMPTS: 3600, // Upper bound on status checks
    TIMEOUT_DURATION_MS: 7200000, // 2 hours in milliseconds
    INITIAL_DELAY_MS: 1000, // Wait 1 second before first poll
  },

  // API request timeouts
  TIMEOUTS: {
    SUBMIT_REQUEST_MS: 30000, // 30 seconds for submit requests
    POLL_REQUEST_MS: 30000, // 30 seconds for poll requests
    LOCAL_SUBMIT_REQUEST_MS: 300000, // 5 minutes for local submit (Modal cold starts)
  },

  // Batch processing configuration
  BATCH: {
    // Each conversion polls for status, so many at once quickly hits the API's rate limits
    MAX_CONCURRENT: 10, // Maximum concurrent conversions in paid mode
    MAX_RETRIES: 3, // Number of retry attempts for failed conversions
    RETRY_DELAY_BASE_MS: 1000, // Base delay for exponential backoff (1 second)
    RETRY_DELAY_MAX_MS: 32000, // Maximum retry delay (32 seconds)
  },

  // Validation rules
  VALIDATION: {
    MIN_API_KEY_LENGTH: 10,
  },

  // API URLs
  SIGN_UP_URL: 'https://www.datalab.to/app/keys',
} as const
