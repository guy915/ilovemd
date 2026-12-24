import type { LogFn } from '../types'
import { isWrapped, markWrapped, now, safely } from './shared'
import { redactHeaders, redactUrl, redactUrlIn, shouldLogUrl } from './url'

const since = (startTime: number) => `${Date.now() - startTime}ms`

function captureFetch(log: LogFn): () => void {
  const originalFetch = window.fetch
  if (isWrapped(originalFetch)) return () => {}

  window.fetch = markWrapped(async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const [input, init] = args
    const startTime = Date.now()
    // Set only for requests worth logging
    let target: { method: string; url: string; rawUrl: string } | undefined

    safely('fetch request', () => {
      // Read only url, method and headers: touching the body would consume it
      const request = input instanceof Request ? input : undefined
      const rawUrl = request ? request.url : String(input ?? '')
      if (!shouldLogUrl(rawUrl)) return

      const method = init?.method || request?.method || 'GET'
      target = { method, url: redactUrl(rawUrl), rawUrl }

      const headers = init?.headers
        ?? (request && !request.headers.keys().next().done ? request.headers : undefined)

      log('info', 'Network Request (fetch)', {
        method,
        url: target.url,
        headers: JSON.stringify(headers ? redactHeaders(headers) : 'None'),
        occurredAt: now()
      })
    })

    try {
      const response = await originalFetch(...args)

      safely('fetch response', () => {
        if (!target) return
        log('success', 'Network Response (fetch)', {
          method: target.method,
          url: target.url,
          status: response.status,
          statusText: response.statusText,
          duration: since(startTime),
          responseSize: response.headers.get('content-length') || 'Unknown',
          contentType: response.headers.get('content-type'),
          occurredAt: now()
        })
      })

      return response
    } catch (error) {
      safely('fetch error', () => {
        if (!target) return
        const err = error as Error
        const message = err?.message || err?.toString()
        log('error', 'Network Error (fetch)', {
          method: target.method,
          url: target.url,
          error: typeof message === 'string' ? redactUrlIn(message, target.rawUrl) : message,
          duration: since(startTime),
          occurredAt: now()
        })
      })

      throw error
    }
  })

  return () => {
    window.fetch = originalFetch
  }
}

function captureXHR(log: LogFn): () => void {
  const { open: originalOpen, send: originalSend } = XMLHttpRequest.prototype
  if (isWrapped(originalOpen)) return () => {}

  // Holds only requests worth logging
  const requests = new WeakMap<XMLHttpRequest, { method: string; url: string; startTime: number }>()

  XMLHttpRequest.prototype.open = markWrapped(function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null
  ) {
    requests.delete(this)
    safely('XHR request', () => {
      const rawUrl = String(url)
      if (!shouldLogUrl(rawUrl)) return

      const request = { method, url: redactUrl(rawUrl), startTime: Date.now() }
      requests.set(this, request)
      log('info', 'Network Request (XHR)', { method, url: request.url, occurredAt: now() })
    })

    return originalOpen.call(this, method, url, async ?? true, username, password)
  })

  XMLHttpRequest.prototype.send = markWrapped(function (
    this: XMLHttpRequest,
    body?: XMLHttpRequestBodyInit | Document | null
  ) {
    const request = requests.get(this)

    if (request) {
      const { method, url, startTime } = request

      this.addEventListener('load', () => safely('XHR response', () => {
        log('success', 'Network Response (XHR)', {
          method,
          url,
          status: this.status,
          statusText: this.statusText,
          duration: since(startTime),
          responseSize: this.response?.length || 'Unknown',
          occurredAt: now()
        })
      }))

      this.addEventListener('error', () => safely('XHR error', () => {
        log('error', 'Network Error (XHR)', {
          method,
          url,
          duration: since(startTime),
          occurredAt: now()
        })
      }))
    }

    return originalSend.call(this, body)
  })

  return () => {
    XMLHttpRequest.prototype.open = originalOpen
    XMLHttpRequest.prototype.send = originalSend
  }
}

export function captureNetwork(log: LogFn): () => void {
  const restoreFetch = captureFetch(log)
  const restoreXHR = captureXHR(log)

  return () => {
    restoreFetch()
    restoreXHR()
  }
}
