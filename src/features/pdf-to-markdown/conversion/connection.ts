/** Whether the browser knows it has no network. The opposite is never sure: it may just not know. */
export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/** Resolves once the browser is online again, or when the signal aborts */
export function untilOnline(signal?: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (!isOffline() || signal?.aborted) return resolve()
    const finish = () => {
      window.removeEventListener('online', finish)
      signal?.removeEventListener('abort', finish)
      resolve()
    }
    window.addEventListener('online', finish)
    signal?.addEventListener('abort', finish)
  })
}
