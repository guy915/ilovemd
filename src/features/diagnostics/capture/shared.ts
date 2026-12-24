type Wrapped = { __wrapped__?: boolean }

// A nested provider must not wrap what an outer or inner one already wraps
export const isWrapped = (fn: object) => (fn as Wrapped).__wrapped__ === true

export const markWrapped = <T extends object>(fn: T): T & Wrapped =>
  Object.assign(fn, { __wrapped__: true })

export const now = () => new Date().toISOString()

export function safely(what: string, log: () => void): void {
  try {
    log()
  } catch (error) {
    console.error(`Failed to log ${what}:`, error)
  }
}
