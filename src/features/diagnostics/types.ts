/**
 * Log entry type/severity
 */
export type LogType = 'info' | 'success' | 'error'

/**
 * Individual log entry in the diagnostic logging system
 */
export interface LogEntry {
  /** Unique sequential ID (persists across navigation) */
  id: number
  /** Human-readable timestamp (HH:MM:SS format) */
  timestamp: string
  /** Log type/severity */
  type: LogType
  /** Descriptive message of what happened */
  message: string
  /** Optional structured data with additional context */
  data?: Record<string, unknown> | null
}

/**
 * Logging context API
 */
export interface LogContextValue {
  /** Array of all log entries */
  logs: LogEntry[]
  /** Add a new log entry */
  addLog: (type: LogType, message: string, data?: Record<string, unknown> | null) => void
  /** Clear all logs */
  clearLogs: () => void
}

export type LogFn = LogContextValue['addLog']
