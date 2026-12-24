import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash, createHmac } from 'node:crypto'
import { NextRequest } from 'next/server'
import { POST } from './route'


const NOW = 1_800_000_000

const post = (headers: Record<string, string> = {}) =>
  POST(new NextRequest('http://localhost:3000/api/marker/token', { method: 'POST', headers }))

const hashOf = (ip: string) => createHash('sha256').update(`ilovemd:${ip}`).digest('hex').slice(0, 32)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW * 1000 + 999 })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('POST /api/marker/token', () => {
  it.each([undefined, '', '   '])('returns a null token when the secret is %j', async (secret) => {
    vi.stubEnv('MODAL_TOKEN_SECRET', secret)
    const response = await post()
    expect(response.status).toBe(200)
    expect(await response.json()).toStrictEqual({ success: true, token: null })
    expect(response.headers.get('cache-control')).toBeNull()
  })

  it.each<[string, Record<string, string>, string]>([
    ['the first x-forwarded-for entry', { 'x-forwarded-for': ' 203.0.113.7 , 10.0.0.1', 'x-real-ip': '1.1.1.1' }, '203.0.113.7'],
    ['x-real-ip without x-forwarded-for', { 'x-real-ip': ' 198.51.100.2 ' }, '198.51.100.2'],
    ['x-real-ip when the first forwarded entry is empty', { 'x-forwarded-for': ',10.0.0.1', 'x-real-ip': '1.1.1.1' }, '1.1.1.1'],
    ['"unknown" with no IP headers', {}, 'unknown'],
  ])('signs a token using %s', async (_name, headers, ip) => {
    vi.stubEnv('MODAL_TOKEN_SECRET', ' s3cret ')
    const response = await post(headers)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(body).toStrictEqual({ success: true, token: expect.any(String) })

    const parts = (body.token as string).split('.')
    expect(parts).toHaveLength(4)
    const [expires, nonce, ipHash, signature] = parts
    expect(expires).toBe(String(NOW + 840))
    expect(nonce).toMatch(/^[0-9a-f]{32}$/)
    expect(ipHash).toBe(hashOf(ip))
    expect(signature).toBe(createHmac('sha256', 's3cret').update(`${expires}.${nonce}.${ipHash}`).digest('base64url'))
  })

  it('issues a different token on every call', async () => {
    vi.stubEnv('MODAL_TOKEN_SECRET', 's3cret')
    const first = await (await post()).json()
    const second = await (await post()).json()
    expect(first.token).not.toBe(second.token)
  })
})
