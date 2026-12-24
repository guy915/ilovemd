import { act, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { useWasOnScreen } from './useWasOnScreen'

function Probe() {
  const ref = useRef<HTMLParagraphElement>(null)
  return <p ref={ref}>{useWasOnScreen(ref) ? 'drawn' : 'empty'}</p>
}

afterEach(() => vi.unstubAllGlobals())

it('is true from the first time on the screen', () => {
  let notify = (_entries: { isIntersecting: boolean }[]) => {}
  const disconnect = vi.fn()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof notify) { notify = callback }
    observe() {}
    disconnect = disconnect
  })
  render(<Probe />)
  act(() => notify([{ isIntersecting: false }]))
  expect(screen.getByText('empty')).toBeInTheDocument()
  act(() => notify([{ isIntersecting: true }]))
  expect(screen.getByText('drawn')).toBeInTheDocument()
  expect(disconnect).toHaveBeenCalled()
})

it('is true at once in a browser that cannot tell', () => {
  render(<Probe />)
  expect(screen.getByText('drawn')).toBeInTheDocument()
})
