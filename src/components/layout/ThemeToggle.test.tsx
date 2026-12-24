import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import ThemeToggle from './ThemeToggle'

const toggle = () => screen.getByRole('switch', { name: 'Dark mode' })

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
})

afterEach(() => localStorage.clear())

describe('ThemeToggle', () => {
  it('shows the current mode', () => {
    document.documentElement.dataset.theme = 'dark'
    render(<ThemeToggle />)
    expect(toggle()).toHaveAttribute('aria-checked', 'true')
  })

  it('switches and saves the choice, without view transitions', async () => {
    expect(document.startViewTransition).toBeUndefined()
    render(<ThemeToggle />)
    expect(toggle()).toHaveAttribute('aria-checked', 'false')

    // The switch follows data-theme through an observer, which reports a moment later
    await act(async () => void fireEvent.click(toggle()))
    expect(toggle()).toHaveAttribute('aria-checked', 'true')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('theme')).toBe('dark')

    await act(async () => void fireEvent.click(toggle()))
    expect(toggle()).toHaveAttribute('aria-checked', 'false')
    expect(localStorage.getItem('theme')).toBe('light')
  })

  it('follows a change made elsewhere', async () => {
    render(<ThemeToggle />)
    await act(async () => {
      document.documentElement.dataset.theme = 'dark'
    })
    expect(toggle()).toHaveAttribute('aria-checked', 'true')
  })
})
