import type { LogFn } from '../types'
import { reportError } from './report'
import { now, safely } from './shared'
import { redactUrl, shouldLogUrl } from './url'

const stackOf = (error?: Error) =>
  error?.stack ? error.stack.split('\n').slice(0, 8).join('\n') : 'No stack trace available'

export function captureErrors(log: LogFn): () => void {
  // Stops an error raised while logging from being logged in turn
  let logging = false

  const guarded = (what: string, write: () => void) => {
    if (logging) return
    logging = true
    safely(what, write)
    logging = false
  }

  const handleError = (event: ErrorEvent) => guarded('error', () => {
    const target = event.target as (HTMLElement & { src?: string; href?: string }) | null

    // Resource loading errors target an element and carry no error object
    if (target?.tagName && !event.error) {
      const resourceUrl = target.src || target.href || 'Unknown URL'
      if (!shouldLogUrl(resourceUrl)) return

      log('error', 'Resource Loading Failed', {
        resourceType: target.tagName.toLowerCase(),
        resourceUrl: redactUrl(resourceUrl),
        pageUrl: window.location.href,
        occurredAt: now()
      })
      return
    }

    reportError(event.error, event.message, event.filename)
    log('error', 'JavaScript Error', {
      message: event.message,
      filename: event.filename,
      line: event.lineno,
      column: event.colno,
      error: event.error?.toString(),
      errorType: event.error?.name,
      stack: stackOf(event.error),
      url: window.location.href,
      occurredAt: now(),
      userAgent: navigator.userAgent
    })
  })

  const handleRejection = (event: PromiseRejectionEvent) => guarded('promise rejection', () => {
    const reason = event.reason as Error | undefined
    reportError(reason, reason?.toString() || 'Unknown reason')
    log('error', 'Unhandled Promise Rejection', {
      reason: reason?.toString() || 'Unknown reason',
      reasonType: reason?.name,
      stack: stackOf(reason),
      url: window.location.href,
      occurredAt: now()
    })
  })

  // Capture phase: resource errors do not bubble
  window.addEventListener('error', handleError, true)
  window.addEventListener('unhandledrejection', handleRejection)

  return () => {
    window.removeEventListener('error', handleError, true)
    window.removeEventListener('unhandledrejection', handleRejection)
  }
}
