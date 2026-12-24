import { describe, it, expect, vi, afterEach } from 'vitest'
import { captureConsole } from './console'

describe('captureConsole', () => {
  afterEach(() => vi.restoreAllMocks())

  it('restores the console methods on cleanup', () => {
    const before = [console.error, console.warn, console['log']]

    captureConsole(vi.fn())()

    expect([console.error, console.warn, console['log']]).toEqual(before)
  })

  it('still calls the console when logging throws, even if that logs to the console', () => {
    const original = vi.spyOn(console, 'error').mockImplementation(() => {})
    const restore = captureConsole(() => {
      console.error('nested')
      throw new Error('log failed')
    })

    expect(() => console.error('outer')).not.toThrow()
    restore()

    expect(original.mock.calls).toEqual([['nested'], ['outer']])
  })

  it('logs a circular object instead of throwing', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const log = vi.fn()
    const circular: Record<string, unknown> = {}
    circular.self = circular
    const restore = captureConsole(log)

    console.warn(circular)
    restore()

    expect(log).toHaveBeenCalledWith('error', 'Console Warning', expect.objectContaining({ message: '[object Object]' }))
  })
})
