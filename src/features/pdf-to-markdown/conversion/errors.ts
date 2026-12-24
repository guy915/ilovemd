/** Failures of the conversion engine, and how raw failure text becomes a readable message. */

export const CANCELLED_ERROR = 'Conversion cancelled'

/** Shown when a conversion finishes but the file has no text (for example, a blank PDF) */
export const NO_TEXT_FOUND_ERROR = 'No text was found in this file. It may be blank.'

/** Shown when the PDF is password-protected */
export const ENCRYPTED_PDF_ERROR = 'This PDF is password-protected. Remove the password and try again.'

/** Shown when the PDF is damaged or not a real PDF */
export const DAMAGED_PDF_ERROR = 'This PDF is damaged or is not a valid PDF file.'

/** Shown when a picture can't be opened */
export const DAMAGED_PICTURE_ERROR = 'This picture is damaged or is not a PNG, JPG or WebP file.'

interface ErrorDetails {
  /** The reason alone, for the visitor. The message also names the step, for the logs. */
  reason?: string
  /** HTTP status, if the failure was a rejected request */
  status?: number
  /**
   * Whether converting the same file again can help. A damaged PDF fails the same way every
   * time, and in paid mode each conversion is charged.
   */
  retryable?: boolean
  /** The PDF itself is the problem, so even a retry by the user can't help */
  badFile?: boolean
  /** Every other file would fail the same way, for example because the API key is wrong */
  stopsRun?: boolean
  /** The service takes no new files for this long */
  retryAfterMs?: number
  /** No response at all: the connection is the problem, not the file */
  network?: boolean
  /** The job may still be running. Asking for it again is better than converting it twice. */
  jobKept?: boolean
}

export class ConversionError extends Error {
  readonly details: ErrorDetails

  constructor(message: string, details: ErrorDetails = {}) {
    super(message)
    this.name = 'ConversionError'
    this.details = details
  }

  get status(): number | undefined {
    return this.details.status
  }

  /** What the visitor sees */
  get visitorMessage(): string {
    return this.details.reason ?? this.message
  }

  get retryable(): boolean {
    const { retryable = true, badFile, stopsRun } = this.details
    return retryable && !badFile && !stopsRun
  }
}

/** The message of anything that was thrown */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Client errors are permanent, except for timeouts (408) and rate limits (429) */
export function isTemporaryStatus(status: number): boolean {
  return status < 400 || status >= 500 || status === 408 || status === 429
}

/** What a rejected response says */
export interface Rejection {
  status: number
  /** The reason, if the response has one */
  reason: string
  /** Whether the reason came from the service, not from a gateway in between */
  fromService: boolean
  retryAfterMs?: number
}

/**
 * The error for a submit request that was rejected
 * @param classify - What this service's statuses mean beyond temporary or permanent
 */
export async function submitError(
  prefix: string,
  response: Response,
  classify: (rejection: Rejection) => ErrorDetails = () => ({})
): Promise<ConversionError> {
  const rejection = await readRejection(response)
  const { status } = rejection
  const details = classify(rejection)
  // About the whole run, the service's own sentence says enough
  const message = (details.stopsRun || details.retryAfterMs) && rejection.fromService
    ? rejection.reason
    : describe(prefix, rejection)
  return new ConversionError(message, {
    status,
    retryable: isTemporaryStatus(status),
    badFile: status === 413,
    // Text from a gateway makes no sense without the step and the status
    ...(rejection.fromService || status === 413 ? { reason: rejection.reason } : {}),
    ...details,
  })
}

/**
 * The error for any other rejected request (status check, token, storage upload).
 * A new attempt starts from the submit again, so these are always worth a retry.
 */
export async function requestError(prefix: string, response: Response): Promise<ConversionError> {
  return new ConversionError(describe(prefix, await readRejection(response)), { status: response.status })
}

/** `fetch`, with a readable error when there is no response at all */
export async function send(prefix: string, url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (error) {
    if (init?.signal?.aborted) throw error
    throw new ConversionError(`${prefix}. Check your internet connection and try again.`, { network: true })
  }
}

function describe(prefix: string, { status, reason }: Rejection): string {
  return `${prefix}: ${status}${reason ? ` - ${reason}` : ''}`
}

/** The error for a job that the service reports as failed */
export function jobError(serviceName: string, reason: string | undefined): ConversionError {
  if (!reason) return new ConversionError(`Conversion failed on ${serviceName}`)
  const message = describeJobError(reason)
  const isBadPdf = message === ENCRYPTED_PDF_ERROR || message === DAMAGED_PDF_ERROR ||
    message === 'This PDF has no pages.' || message.startsWith('This picture is ')
  return new ConversionError(`Conversion failed on ${serviceName}: ${message}`, {
    reason: message,
    badFile: isBadPdf,
    // It ran for two hours: a second try would only use up more of the free converter
    // A page range outside the PDF works only after the visitor changes it.
    retryable: !/timed out|nothing to convert/i.test(message),
    stopsRun: message.startsWith('Gemini did not accept the API key'),
  })
}

/**
 * Turn a raw failure reason from the conversion service into a readable message.
 * The PDF library reports password-protected and damaged files with technical text,
 * for example "Unexpected error: Failed to load document (PDFium: Incorrect password error)."
 */
export function describeJobError(raw: string): string {
  const lower = raw.toLowerCase()
  if (lower.includes('password') || lower.includes('encrypted')) {
    return ENCRYPTED_PDF_ERROR
  }
  if (lower.includes('failed to load document') || lower.includes('data format error') ||
    lower.includes('damaged or is not a pdf')) {
    return DAMAGED_PDF_ERROR
  }
  return raw.replace(/^Unexpected error:\s*/i, '')
}

const MAX_DETAIL_LENGTH = 200

/**
 * Read a failed response. Our routes and Modal return JSON with an `error`.
 * Requests that are too large are rejected by the hosting platform before they reach our
 * route, with a body that is not JSON.
 */
async function readRejection(response: Response): Promise<Rejection> {
  const { status } = response
  if (status === 413) {
    return { status, reason: 'File is too large to upload through the server. Try a smaller PDF.', fromService: false }
  }

  let text: string
  try {
    text = (await response.text()).trim()
  } catch {
    return { status, reason: '', fromService: false }
  }

  try {
    const data = JSON.parse(text) as
      { error?: unknown; retry_after?: unknown; details?: { retry_after?: unknown } } | null
    if (typeof data?.error === 'string' && data.error) {
      // In seconds. Our API routes pass it on in `details`.
      const seconds = data.retry_after ?? data.details?.retry_after
      return {
        status,
        reason: data.error,
        fromService: true,
        ...(typeof seconds === 'number' && seconds > 0 ? { retryAfterMs: seconds * 1000 } : {}),
      }
    }
  } catch {
    // Not JSON: show the text itself
  }
  const reason = text.length > MAX_DETAIL_LENGTH ? `${text.slice(0, MAX_DETAIL_LENGTH)}...` : text
  return { status, reason, fromService: false }
}
