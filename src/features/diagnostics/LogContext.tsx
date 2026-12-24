'use client'

import { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef, ReactNode } from 'react'
import type { LogEntry, LogFn, LogContextValue } from '@/features/diagnostics/types'
import { sessionStore } from '@/lib/storage'
import { captureConsole } from './capture/console'
import { captureErrors } from './capture/errors'
import { captureNetwork } from './capture/network'

const LogContext = createContext<LogContextValue | undefined>(undefined)
const LOGS_STORAGE_KEY = 'diagnosticLogs'
const LOG_COUNTER_KEY = 'diagnosticLogCounter'
const MAX_LOGS = 50
const LOGS_KEPT_WHEN_FULL = 30
const MAX_RECENT_LOGS = 50
const DEDUP_WINDOW_MS = 50 // React Strict Mode runs things twice

function loadLogs(): LogEntry[] {
  try {
    const stored: unknown = JSON.parse(sessionStore.getItem(LOGS_STORAGE_KEY) || '[]')
    return Array.isArray(stored) ? stored : []
  } catch (error) {
    console.error('Error parsing logs from sessionStorage:', error)
    return []
  }
}

export function LogProvider({ children }: { children: ReactNode }) {
  const [logs, setLogs] = useState<LogEntry[]>(loadLogs)
  // Null until the first log reads it from storage
  const nextIdRef = useRef<number | null>(null)
  // Hash of each recent log to when it was seen, oldest first
  const recentLogsRef = useRef(new Map<string, number>())
  const saveFailedRef = useRef(false)

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      // Report only the first of a run of failures: the report is itself logged, which saves again
      const report = (write: () => void) => {
        if (saveFailedRef.current) return
        saveFailedRef.current = true
        write()
      }

      try {
        // When all the logs don't fit, save the most recent ones
        const saved =
          sessionStore.setItem(LOGS_STORAGE_KEY, JSON.stringify(logs)) ||
          sessionStore.setItem(LOGS_STORAGE_KEY, JSON.stringify(logs.slice(-LOGS_KEPT_WHEN_FULL)))
        if (saved) saveFailedRef.current = false
        else report(() => console.warn('Failed to save logs to sessionStorage'))
      } catch (error) {
        report(() => console.error('Error stringifying logs for sessionStorage:', error))
      }
    }, 1000)

    return () => clearTimeout(timeoutId)
  }, [logs])

  const addLog = useCallback<LogFn>((type, message, data = null) => {
    const dataKeys = data ? Object.keys(data).filter(k => k !== 'timestamp').sort().join(',') : ''
    const dataValuesSnippet = data ? JSON.stringify(data).slice(0, 32) : ''
    const hash = `${type}:${message}:${dataKeys}:${dataValuesSnippet}`
    const now = Date.now()

    const recentLogs = recentLogsRef.current
    const lastSeen = recentLogs.get(hash)
    if (lastSeen && now - lastSeen < DEDUP_WINDOW_MS) return

    recentLogs.delete(hash) // Re-inserting moves it to the newest end
    recentLogs.set(hash, now)
    if (recentLogs.size > MAX_RECENT_LOGS) recentLogs.delete(recentLogs.keys().next().value!)

    if (nextIdRef.current === null) {
      const savedId = parseInt(sessionStore.getItem(LOG_COUNTER_KEY) ?? '', 10) || 1
      // A failed read warns, and that warning is logged (taking an id) before the read returns
      nextIdRef.current ??= savedId
    }
    const id = nextIdRef.current++
    // Saved at once, so ids stay unique if the page unloads before the logs are saved
    sessionStore.setItem(LOG_COUNTER_KEY, String(id + 1))

    const newLog: LogEntry = { timestamp: new Date().toLocaleTimeString(), type, message, data, id }
    setLogs(prev => [...prev, newLog].slice(-MAX_LOGS))
  }, [])

  const clearLogs = useCallback(() => {
    setLogs([])
    nextIdRef.current = 1
    recentLogsRef.current.clear()
    sessionStore.removeItem(LOGS_STORAGE_KEY)
    sessionStore.removeItem(LOG_COUNTER_KEY)
  }, [])

  useEffect(() => {
    const cleanups = [captureErrors, captureConsole, captureNetwork].map(capture => capture(addLog))
    return () => cleanups.forEach(cleanup => cleanup())
  }, [addLog])

  const value = useMemo(() => ({ logs, addLog, clearLogs }), [logs, addLog, clearLogs])

  return <LogContext.Provider value={value}>{children}</LogContext.Provider>
}

export function useLogs(): LogContextValue {
  const context = useContext(LogContext)
  if (!context) {
    throw new Error('useLogs must be used within LogProvider')
  }
  return context
}
