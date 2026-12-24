import { describe, it, expect, vi } from 'vitest'
import { captureErrors } from './errors'

function failToLoad(src: string) {
  const img = document.createElement('img')
  img.src = src
  document.body.append(img)
  img.dispatchEvent(new Event('error'))
  img.remove()
}

describe('captureErrors', () => {
  it('redacts a cross-origin resource URL, and stops listening on cleanup', () => {
    const log = vi.fn()
    const restore = captureErrors(log)

    failToLoad('https://cdn.example.com/a.png?signature=sig123')
    restore()
    failToLoad('https://cdn.example.com/b.png')

    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0][2].resourceUrl).toBe('https://cdn.example.com/a.png?[REDACTED]')
  })
})
