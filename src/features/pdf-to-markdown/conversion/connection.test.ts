import { describe, it, expect, vi, afterEach } from 'vitest'
import { isOffline, untilOnline } from './connection'

const offline = () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

afterEach(() => {
  vi.restoreAllMocks()
})

/** Whether the promise has resolved by now */
async function isResolved(promise: Promise<void>) {
  let resolved = false
  void promise.then(() => (resolved = true))
  await new Promise(r => setTimeout(r, 0))
  return resolved
}

describe('connection', () => {
  it('knows when the browser is offline', () => {
    expect(isOffline()).toBe(false)
    offline()
    expect(isOffline()).toBe(true)
  })

  it('does not wait when online or already aborted', async () => {
    expect(await isResolved(untilOnline())).toBe(true)
    offline()
    expect(await isResolved(untilOnline(AbortSignal.abort()))).toBe(true)
  })

  it.each(['online', 'abort'])('waits until %s', async event => {
    offline()
    const controller = new AbortController()
    const promise = untilOnline(controller.signal)
    expect(await isResolved(promise)).toBe(false)
    if (event === 'online') window.dispatchEvent(new Event('online'))
    else controller.abort()
    expect(await isResolved(promise)).toBe(true)
  })
})
