import type { LogEntry } from './types'

interface ReportContext {
  now: Date
  url: string
  userAgent: string
}

const formatEntry = (log: LogEntry) =>
  `#${log.id} [${log.timestamp}] ${log.type.toUpperCase()}: ${log.message}${log.data ? '\n' + JSON.stringify(log.data, null, 2) : ''}`

/** The text put on the clipboard: an explanation for whoever receives it, then the logs */
export function formatLogReport(logs: LogEntry[], { now, url, userAgent }: ReportContext): string {
  const count = (type: LogEntry['type']) => logs.filter(log => log.type === type).length
  const sessionStart = logs.length > 0 ? logs[0].timestamp : now.toLocaleTimeString()

  const header = `=== ABOUT THESE DIAGNOSTIC LOGS ===
This is a diagnostic logging system that tracks all user interactions, application
events, and errors that occur while using iLoveMD. These logs provide a complete
timeline of what happened during your session, making it easier to troubleshoot issues
and understand application behavior. If you encounter problems, share these logs when
asking for help - they contain valuable context for debugging.

=== WHAT THIS TOOL TRACKS ===
Navigation & Page Events:
- Page loads and component mounts
- Navigation link clicks (header, logo, home page)
- Route changes and browser navigation

User Interactions:
- File uploads (drag-drop, browser selection)
- File validation (success and failures with metadata)
- Button clicks and form submissions
- All tool interactions

Application Events:
- localStorage operations (API key saves, preference updates)
- File processing operations
- Download triggers
- API calls with timing (request/response, duration)

Error Tracking:
- Validation errors (file size, type mismatches)
- Network errors (API failures, timeouts)
- 404 errors (invalid routes)
- Application crashes (via ErrorBoundary)

Performance Metrics:
- API response times (milliseconds)
- Polling durations
- Total operation times

=== SESSION DETAILS ===
Date: ${now.toLocaleDateString()} ${now.toLocaleTimeString()}
Session Start: ${sessionStart}
Current URL: ${url}
Browser: ${userAgent}

=== STATISTICS ===
Total Logs: ${logs.length}
├─ Errors: ${count('error')}
├─ Success: ${count('success')}
└─ Info: ${count('info')}

=== LEGEND ===
ERROR   - Errors, failures, exceptions (shown in red)
SUCCESS - Successful operations, completions (shown in green)
INFO    - General information, events (shown in gray)

Log Format: #ID [timestamp] TYPE: message
- ID: Sequential log number (persists across navigation)
- Timestamp: When the event occurred
- Data: Additional context (JSON format)

=== LOGS ===
`

  return header + logs.map(formatEntry).join('\n\n')
}
