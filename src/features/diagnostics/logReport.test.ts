import { describe, it, expect } from 'vitest'
import { formatLogReport } from './logReport'
import type { LogEntry } from './types'

const context = { now: new Date(2031, 5, 15, 12, 30), url: 'https://ilovemd.app/x', userAgent: 'TestAgent' }

describe('formatLogReport', () => {
  it('fills in the session details, counts by type and lists the entries', () => {
    const logs: LogEntry[] = [
      { id: 4, timestamp: '10:00:00', type: 'error', message: 'Broke', data: { code: 1 } },
      { id: 5, timestamp: '10:00:01', type: 'success', message: 'Fixed', data: null },
      { id: 6, timestamp: '10:00:02', type: 'success', message: 'Done' },
    ]
    const report = formatLogReport(logs, context)

    expect(report).toContain(`Date: ${context.now.toLocaleDateString()} ${context.now.toLocaleTimeString()}
Session Start: 10:00:00
Current URL: https://ilovemd.app/x
Browser: TestAgent`)
    expect(report).toContain(`Total Logs: 3
├─ Errors: 1
├─ Success: 2
└─ Info: 0`)
    expect(report.split('=== LOGS ===\n')[1]).toBe(`#4 [10:00:00] ERROR: Broke
{
  "code": 1
}

#5 [10:00:01] SUCCESS: Fixed

#6 [10:00:02] SUCCESS: Done`)
  })

  it('starts the session now when there are no logs', () => {
    const report = formatLogReport([], context)

    expect(report).toContain(`Session Start: ${context.now.toLocaleTimeString()}\n`)
    expect(report.endsWith('=== LOGS ===\n')).toBe(true)
  })
})
