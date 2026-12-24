import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { currentTheme, setTheme, THEME_SCRIPT } from './theme'

const root = document.documentElement
let meta: HTMLMetaElement

beforeEach(() => {
  localStorage.clear()
  delete root.dataset.theme
  meta = document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' }))
})

afterEach(() => {
  meta.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('currentTheme and setTheme', () => {
  it('is light until dark is set', () => {
    expect(currentTheme()).toBe('light')
    root.dataset.theme = 'dark'
    expect(currentTheme()).toBe('dark')
  })

  it('applies, saves and colours the browser bar', () => {
    setTheme('dark')
    expect(currentTheme()).toBe('dark')
    expect(localStorage.getItem('theme')).toBe('dark')
    expect(meta.content).toBe('#141c31')
    setTheme('light')
    expect(currentTheme()).toBe('light')
    expect(meta.content).toBe('#ffffff')
  })

  it('still applies when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    setTheme('dark')
    expect(currentTheme()).toBe('dark')
  })
})

describe('THEME_SCRIPT', () => {
  /** Run the script with a system that prefers `dark`; returns a way to change that */
  function run(dark: boolean) {
    let onChange = () => {}
    const query = { matches: dark, addEventListener: (_: string, listener: () => void) => (onChange = listener) }
    vi.stubGlobal('matchMedia', vi.fn(() => query))
    // The script also listens on the window: keep that from outliving the test
    const listen = vi.spyOn(window, 'addEventListener').mockImplementation(() => {})
    new Function(THEME_SCRIPT)()
    listen.mockRestore()
    return (next: boolean) => {
      query.matches = next
      onChange()
    }
  }

  it('follows the system, also when it changes', () => {
    const system = run(true)
    expect(currentTheme()).toBe('dark')
    expect(meta.content).toBe('#141c31')
    system(false)
    expect(currentTheme()).toBe('light')
    expect(meta.content).toBe('#ffffff')
    expect(localStorage.getItem('theme')).toBeNull()
  })

  it.each([
    ['light', true],
    ['dark', false],
  ])('lets a saved %s choice win over the system', (saved, systemDark) => {
    localStorage.setItem('theme', saved)
    const system = run(systemDark)
    expect(currentTheme()).toBe(saved)
    system(systemDark)
    expect(currentTheme()).toBe(saved)
  })

  it.each([true, false])('ignores an invalid saved value (system dark: %s)', (dark) => {
    localStorage.setItem('theme', 'purple')
    run(dark)
    expect(currentTheme()).toBe(dark ? 'dark' : 'light')
  })
})
