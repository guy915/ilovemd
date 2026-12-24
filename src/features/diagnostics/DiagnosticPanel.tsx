'use client'

import { useEffect, useRef, useSyncExternalStore } from 'react'
import Button from '@/components/common/Button'
import { CloseIcon } from '@/components/common/icons'
import { useLogs } from '@/features/diagnostics/LogContext'
import { formatLogReport } from './logReport'
import type { LogEntry, LogType } from './types'

const TYPE_COLORS: Record<LogType, string> = {
  error: 'text-danger',
  success: 'text-success',
  info: 'text-ink',
}

function LogEntryRow({ log }: { log: LogEntry }) {
  return (
    <div className={`mb-2 ${TYPE_COLORS[log.type]}`}>
      <div className="flex items-start gap-2">
        <span className="text-muted text-xs font-mono select-all" title="Log ID (click to select)">
          #{log.id}
        </span>
        <div className="flex-1">
          <span className="text-muted">[{log.timestamp}]</span>{' '}
          <span className="font-bold">
            {log.type.toUpperCase()}:
          </span>{' '}
          {log.message}
          {log.data && (
            <pre className="ml-4 mt-1 text-xs text-muted overflow-x-auto whitespace-pre-wrap wrap-break-word">
              {JSON.stringify(log.data, null, 2)}
            </pre>
          )}
        </div>
      </div>
    </div>
  )
}

const ADDRESS = '#logs'

const isAsked = () => window.location.hash === ADDRESS

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

function close() {
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  // replaceState reports nothing by itself
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

/** The logs of this tab. Not for visitors: nothing links to it, and it opens with #logs after the address of any page. */
export default function DiagnosticPanel() {
  const isOpen = useSyncExternalStore(subscribe, isAsked, () => false)
  return isOpen ? <Panel /> : null
}

function Panel() {
  const { logs, addLog, clearLogs } = useLogs()
  const logsContainerRef = useRef<HTMLDivElement>(null)

  // Follow the latest entry (without animation, which is slow with many logs)
  useEffect(() => {
    if (logsContainerRef.current) logsContainerRef.current.scrollTop = logsContainerRef.current.scrollHeight
  }, [logs])

  useEffect(() => {
    const closeOnKey = (event: KeyboardEvent) => event.key === 'Escape' && close()
    document.addEventListener('keydown', closeOnKey)
    return () => document.removeEventListener('keydown', closeOnKey)
  }, [])

  const copyLogs = () => {
    const report = formatLogReport(logs, {
      now: new Date(),
      url: window.location.href,
      userAgent: navigator.userAgent,
    })
    navigator.clipboard.writeText(report)
      .then(() => {
        addLog('success', 'Logs copied to clipboard')
      })
      .catch((error) => {
        console.error('Failed to copy logs to clipboard:', error)
        addLog('error', 'Failed to copy logs to clipboard. Please check browser permissions.', {
          error: error instanceof Error ? error.message : String(error)
        })
      })
  }

  return (
    <section
      aria-label="Diagnostic logs"
      className="fixed inset-x-3 top-18 z-60 flex max-h-[70dvh] flex-col rounded-xl border border-line bg-surface text-ink shadow-2xl sm:left-auto sm:w-[32rem]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line py-2 pl-4 pr-2">
        <h2 className="text-lg">Diagnostic logs</h2>
        <div className="flex">
          <Button variant="quiet" size="small" onClick={copyLogs}>Copy</Button>
          <Button variant="quiet" size="small" onClick={clearLogs}>Clear</Button>
          <Button variant="quiet" size="small" onClick={close} aria-label="Close logs">
            <CloseIcon />
          </Button>
        </div>
      </div>

      <div
        ref={logsContainerRef}
        role="region"
        tabIndex={0}
        aria-label="Log entries"
        className="overflow-y-auto overscroll-contain p-4 font-mono text-sm"
      >
        {logs.length === 0
          ? <p className="py-8 text-center text-muted">No logs yet. What you do on this site shows up here.</p>
          : logs.map((log) => <LogEntryRow key={log.id} log={log} />)}
      </div>
    </section>
  )
}
