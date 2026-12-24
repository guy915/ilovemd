import { describe, it, expect } from 'vitest'
import nextConfig from './next.config.mjs'

describe('next.config', () => {
  it('sends the security headers, and no X-Powered-By', async () => {
    const [{ headers }] = await nextConfig.headers!()
    const value = (key: string) => headers.find(header => header.key === key)?.value

    expect(value('Content-Security-Policy')).toContain("img-src 'self' data: blob:;")
    expect(value('Cross-Origin-Opener-Policy')).toBe('same-origin')
    expect(nextConfig.poweredByHeader).toBe(false)
  })
})
