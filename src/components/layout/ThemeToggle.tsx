'use client'

import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { MoonIcon, SunIcon } from '@/components/common/icons'
import { currentTheme, setTheme, type Theme } from '@/lib/theme'

/** Calls back whenever data-theme changes, by this button, another tab or the system */
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] })
  return () => observer.disconnect()
}

const TURN: KeyframeAnimationOptions = { duration: 900, easing: 'cubic-bezier(0.65, 0, 0.2, 1)', fill: 'both' }

/**
 * Turns the whole page over from its top right corner, as in the logo: the old mode is a sheet
 * that folds away, and the new mode lies under it. Changes at once where that is not possible.
 */
function turnPage(theme: Theme) {
  if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setTheme(theme)
    return
  }

  const root = document.documentElement
  const flap = document.createElement('div')
  flap.className = `theme-flap ${theme === 'dark' ? 'from-light' : 'from-dark'}`
  root.classList.add('turning-theme')
  const transition = document.startViewTransition(() => {
    document.body.append(flap)
    flushSync(() => setTheme(theme))
  })
  void transition.ready.then(() => {
    // The fold runs at 45 degrees. `size` is how much of the top edge has been folded away.
    const [w, h] = [window.innerWidth, window.innerHeight]
    const size = w + h
    const cut = (s: number) => `polygon(${w - s}px 0px, ${w}px ${s}px, ${w}px ${2 * size}px, ${-size}px ${2 * size}px, ${-size}px 0px)`
    root.animate({ clipPath: [cut(0), cut(size)] }, { ...TURN, pseudoElement: '::view-transition-old(root)' })
    root.animate({ transform: ['scale(0)', `scale(${size / flap.offsetWidth})`] }, { ...TURN, pseudoElement: '::view-transition-new(theme-flap)' })
  }).catch(() => {})
  void transition.finished.finally(() => {
    flap.remove()
    root.classList.remove('turning-theme')
  })
}

export default function ThemeToggle({ className = '' }: { className?: string }) {
  const theme = useSyncExternalStore<Theme>(subscribe, currentTheme, () => 'light')

  return (
    <button
      type="button"
      role="switch"
      aria-checked={theme === 'dark'}
      aria-label="Dark mode"
      onClick={() => turnPage(theme === 'dark' ? 'light' : 'dark')}
      className={`flex size-11 shrink-0 items-center justify-center rounded-xl text-ink transition-[background-color,scale] duration-150 hover:bg-sunken active:scale-[0.94] ${className}`}
    >
      {/* The mode that a click gives */}
      <SunIcon className="hidden size-6 dark:block" />
      <MoonIcon className="size-6 dark:hidden" />
    </button>
  )
}
