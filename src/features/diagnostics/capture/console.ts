import type { LogFn } from '../types'
import { isWrapped, markWrapped, now } from './shared'

const METHODS = [
  ['error', 'error', 'Console Error'],
  ['warn', 'error', 'Console Warning'],
  ['log', 'info', 'Console Log']
] as const

function format(arg: unknown): string {
  if (typeof arg !== 'object' || arg === null) return String(arg)
  try {
    return JSON.stringify(arg, null, 2)
  } catch {
    // Circular structures and BigInt values
    return String(arg)
  }
}

export function captureConsole(log: LogFn): () => void {
  // Stops a console call made while logging from being logged in turn
  let logging = false

  const restores = METHODS.map(([method, type, label]) => {
    const original = console[method]
    if (isWrapped(original)) return

    console[method] = markWrapped((...args: unknown[]) => {
      if (!logging) {
        logging = true
        try {
          const message = args.map(format).join(' ')
          if (method !== 'log' || !message.startsWith('[Fast Refresh]')) {
            log(type, label, { message, url: window.location.href, occurredAt: now() })
          }
        } catch {
          // Nowhere safe to report this, and the console call must still happen
        } finally {
          logging = false
        }
      }
      original.apply(console, args)
    })

    return () => {
      console[method] = original
    }
  })

  return () => restores.forEach(restore => restore?.())
}
