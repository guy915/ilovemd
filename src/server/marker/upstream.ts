/** Calls to the upstream conversion services (Datalab and Modal). */
import { ApiError } from './http'

// Network error types for better error messaging
export type NetworkErrorType = 'timeout' | 'connection' | 'dns' | 'unknown'

const ERROR_CODE_TYPES: Record<string, NetworkErrorType> = {
  ETIMEDOUT: 'timeout',
  ESOCKETTIMEDOUT: 'timeout',
  UND_ERR_CONNECT_TIMEOUT: 'timeout',
  UND_ERR_HEADERS_TIMEOUT: 'timeout',
  ECONNREFUSED: 'connection',
  ECONNRESET: 'connection',
  EHOSTUNREACH: 'connection',
  UND_ERR_SOCKET: 'connection',
  ENOTFOUND: 'dns',
  EAI_AGAIN: 'dns',
}

/**
 * Identifies the type of network error for better error messaging
 * @param error - The error object to analyze
 * @returns The type of network error
 */
export function getNetworkErrorType(error: unknown): NetworkErrorType {
  // Error properties are more reliable than string matching. Real fetch failures are
  // `TypeError: fetch failed` with the code on `cause`.
  for (const candidate of [error, (error as { cause?: unknown } | null | undefined)?.cause]) {
    if (!candidate || typeof candidate !== 'object') continue
    const { name, code } = candidate as { name?: unknown; code?: unknown }
    if (name === 'AbortError') return 'timeout'
    const type = typeof code === 'string' ? ERROR_CODE_TYPES[code.toUpperCase()] : undefined
    if (type) return type
  }

  // Fallback to string matching (less reliable but still useful)
  const errorMessage = String(error).toLowerCase()
  if (errorMessage.includes('timeout') || errorMessage.includes('timed out')) {
    return 'timeout'
  }
  if (errorMessage.includes('econnrefused') || errorMessage.includes('connection refused')) {
    return 'connection'
  }
  if (errorMessage.includes('enotfound') || errorMessage.includes('dns')) {
    return 'dns'
  }
  return 'unknown'
}

/**
 * Gets a user-friendly error message based on network error type
 * @param errorType - The type of network error
 * @param isLocal - Whether this is for a local Marker instance (default: false)
 * @returns User-friendly error message
 */
export function getNetworkErrorMessage(errorType: NetworkErrorType, isLocal: boolean = false): string {
  // Free mode runs on a hosted Modal deployment, not on the user's machine
  const service = isLocal ? 'free conversion service' : 'Marker API'

  switch (errorType) {
    case 'timeout':
      return `Request timed out. The ${service} is taking too long to respond. Please try again.`
    case 'connection':
      return isLocal
        ? 'Unable to connect to the free conversion service. It may be starting up or temporarily unavailable. Please try again in a minute.'
        : 'Unable to connect to Marker API. The service may be temporarily unavailable.'
    case 'dns':
      return `Unable to resolve ${service} hostname. Please check your ${isLocal ? 'configuration' : 'internet connection'}.`
    default:
      return 'Network error occurred. Please check your internet connection and try again.'
  }
}

/**
 * Validates Marker API submit response structure
 * @param data - The response data to validate
 * @returns True if the data has the expected submit response structure
 */
export function isValidMarkerSubmitResponse(data: unknown): data is {
  error?: string
  message?: string
  request_id?: string
  request_check_url?: string
} {
  if (!data || typeof data !== 'object') return false
  const obj = data as Record<string, unknown>

  // At least one field should be present
  const hasExpectedFields =
    typeof obj.error === 'string' ||
    typeof obj.message === 'string' ||
    typeof obj.request_id === 'string' ||
    typeof obj.request_check_url === 'string'

  return hasExpectedFields
}

/**
 * Validates Marker API poll response structure
 * @param data - The response data to validate
 * @returns True if the data has the expected poll response structure
 */
export function isValidMarkerPollResponse(data: unknown): data is {
  error?: string
  status?: string
  markdown?: string
  progress?: number
} {
  if (!data || typeof data !== 'object') return false
  const obj = data as Record<string, unknown>

  // At least one field should be present
  const hasExpectedFields =
    typeof obj.error === 'string' ||
    typeof obj.status === 'string' ||
    typeof obj.markdown === 'string' ||
    typeof obj.progress === 'number'

  return hasExpectedFields
}

/**
 * Fetch with timeout support
 * @param url - The URL to fetch
 * @param options - Fetch options (any `signal` is replaced by the timeout's)
 * @param timeoutMs - Timeout in milliseconds (default: 30000)
 * @returns Fetch response
 * @throws Error if request times out
 */
export async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number = 30000
): Promise<Response> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`Request timed out after ${timeoutMs / 1000} seconds`)
    }
    throw error
  } finally {
    clearTimeout(timeoutId)
  }
}

/**
 * Read an error message from an upstream error body.
 * The services return `error` or `message`, and FastAPI-style `detail` (string or list).
 */
export function getUpstreamErrorMessage(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined
  const obj = data as Record<string, unknown>
  for (const key of ['error', 'message', 'detail'] as const) {
    const value = obj[key]
    if (typeof value === 'string' && value) return value
    if (key === 'detail' && Array.isArray(value)) {
      const first = value[0] as { msg?: unknown } | undefined
      if (first && typeof first.msg === 'string') return first.msg
    }
  }
  return undefined
}

/**
 * What the server log may say about an upstream body. Its values can quote the visitor's
 * file name, a presigned URL or their converted text, so only its keys are logged.
 */
export function bodyKeys(data: unknown): string[] {
  return data && typeof data === 'object' ? Object.keys(data) : []
}

/** An error's name and code. Messages can quote request headers, URLs or a response body. */
function errorSummary(error: unknown) {
  const { name, code, cause } = (error ?? {}) as { name?: unknown; code?: unknown; cause?: { code?: unknown } }
  return { name, code: code ?? cause?.code }
}

/** fetchWithTimeout that reports a network failure as a 503 */
export async function fetchUpstream(
  url: string,
  options: RequestInit,
  timeoutMs: number,
  isLocal: boolean = false
): Promise<Response> {
  try {
    return await fetchWithTimeout(url, options, timeoutMs)
  } catch (error) {
    const errorType = getNetworkErrorType(error)
    // Only the error type is exposed, not internal error details
    throw new ApiError(503, getNetworkErrorMessage(errorType, isLocal), { errorType }, {
      url: url.split(/[?#]/)[0],
      errorType,
      error: errorSummary(error),
    })
  }
}

/** Read an upstream JSON body, reporting anything else as a 502 */
export async function readJson(response: Response, message: string): Promise<unknown> {
  try {
    return await response.json()
  } catch (error) {
    const { status, statusText } = response
    throw new ApiError(502, message, { httpStatus: status }, { status, statusText, error: errorSummary(error) })
  }
}

/** The 502 for an upstream body without any expected field. Only its keys are exposed. */
export function malformedResponse(message: string, data: unknown): ApiError {
  const receivedKeys = bodyKeys(data)
  return new ApiError(502, message, { receivedKeys }, { receivedKeys })
}

/** What differs between the two services when submitting a job */
export const SERVICES = {
  datalab: {
    isLocal: false,
    invalidJson: 'Received invalid response from Marker API. The service may be experiencing issues.',
    malformed: 'Received malformed response from Marker API',
  },
  modal: {
    isLocal: true,
    invalidJson: 'Received invalid response from local Marker instance. Please ensure Marker is running correctly.',
    malformed: 'Received malformed response from local Marker instance',
  },
}

/** Submit a conversion job and return where to poll for it */
export async function submitJob(
  url: string,
  options: RequestInit,
  timeoutMs: number,
  service: (typeof SERVICES)[keyof typeof SERVICES]
): Promise<{ request_id: string; request_check_url: string }> {
  const response = await fetchUpstream(url, options, timeoutMs, service.isLocal)
  const data = await readJson(response, service.invalidJson)

  if (!response.ok) {
    const { status, statusText } = response
    throw new ApiError(
      status,
      getUpstreamErrorMessage(data) || `API error: ${status}`,
      // Only safe fields
      {
        httpStatus: status,
        requestId: (data as { request_id?: unknown } | null)?.request_id,
        // Seconds until the free converter's limit is over
        retry_after: (data as { retry_after?: unknown } | null)?.retry_after,
      },
      { status, statusText, keys: bodyKeys(data) },
      `API error: ${status}`
    )
  }

  if (!isValidMarkerSubmitResponse(data)) throw malformedResponse(service.malformed, data)

  const { request_id, request_check_url } = data
  if (!request_id || !request_check_url) {
    throw new ApiError(502, 'Invalid API response format (missing required fields)', { httpStatus: 200 }, { keys: bodyKeys(data) })
  }
  return { request_id, request_check_url }
}
