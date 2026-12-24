import type { BatchPolicy } from './types'

/** Longest single timer. A laptop that slept through a timer looks at the clock again within this. */
const MAX_TIMER_MS = 30_000

/** Runs queued items as a batch policy allows. Items can be added at any time. */
export function createPool(
  { maxConcurrent }: BatchPolicy,
  /** Must not reject */
  run: (id: string) => Promise<void>,
  /** Called whenever nothing runs and nothing waits */
  onIdle: () => void
) {
  const waiting: string[] = []
  let active = 0
  let pausedUntil = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const wakeIn = (ms: number) => {
    clearTimeout(timer)
    timer = setTimeout(pump, Math.min(ms, MAX_TIMER_MS))
  }

  function pump() {
    clearTimeout(timer)
    const now = Date.now()
    if (waiting.length === 0) return
    if (now < pausedUntil) {
      if (Number.isFinite(pausedUntil)) wakeIn(pausedUntil - now)
      return
    }
    while (waiting.length > 0 && active < maxConcurrent) {
      active++
      void run(waiting.shift()!).then(() => {
        active--
        if (active === 0 && waiting.length === 0) onIdle()
        else pump()
      })
    }
  }

  return {
    add(ids: string[]) {
      waiting.push(...ids)
      pump()
    },
    /** Put an item back that has to wait for its turn again. Call before its run ends. */
    putBack(id: string) {
      waiting.unshift(id)
    },
    /** Start nothing new before this time (Infinity: until told otherwise). Running items go on. */
    pause(until: number) {
      pausedUntil = until
      pump()
    },
    /** After emptying the queue: report idle if nothing runs any more */
    settle() {
      if (active === 0 && waiting.length === 0) onIdle()
    },
    /** Empty the queue and return what was in it. Running items go on. */
    drain(): string[] {
      return waiting.splice(0)
    },
  }
}
