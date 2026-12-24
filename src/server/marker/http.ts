import { NextRequest, NextResponse } from 'next/server'

/** A failure that is reported to the browser as `{ success: false, error, details? }`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: Record<string, unknown>,
    /** For the server log only, never part of the response. Must not contain API keys, URL queries or file names. */
    readonly cause?: unknown,
    /** What the server log says. Set it when `message` quotes an upstream service. */
    readonly logMessage: string = message
  ) {
    super(message)
  }
}

/** Wrap a route handler so that whatever it throws becomes a JSON error response. */
export function handleErrors<T>(
  label: string,
  fallbackMessage: string,
  handler: (request: NextRequest) => Promise<NextResponse<T>>
) {
  return async (request: NextRequest): Promise<NextResponse<T | { success: false; error: string; details?: Record<string, unknown> }>> => {
    try {
      return await handler(request)
    } catch (error) {
      if (error instanceof ApiError) {
        const { status, message, details, cause, logMessage } = error
        if (cause !== undefined) console.error(`${label}: ${logMessage}`, cause)
        return NextResponse.json({ success: false, error: message, ...(details ? { details } : {}) }, { status })
      }
      console.error(`Unexpected error in ${label}:`, error)
      // No details, to avoid exposing internal error messages
      return NextResponse.json({ success: false, error: fallbackMessage }, { status: 500 })
    }
  }
}
