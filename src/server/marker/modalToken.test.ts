import { describe, it, expect, afterEach, vi } from 'vitest'
import { createHmac } from 'node:crypto'
import { createModalToken, getClientIp, getModalTokenSecret, hashIp, MODAL_TOKEN_TTL_SECONDS, rateLimitAddress } from './modalToken'

describe('modalToken', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  // The same fixed token is checked by the Python side in
  // modal-deployment/tests/test_token.py, so the two implementations can't drift apart.
  it('produces the golden token shared with the Modal backend', () => {
    const token = createModalToken(
      'golden-test-secret',
      '203.0.113.7',
      1900000000 - MODAL_TOKEN_TTL_SECONDS,
      '000102030405060708090a0b0c0d0e0f'
    )
    expect(token).toBe(
      '1900000000.000102030405060708090a0b0c0d0e0f.1512ed403c7a58f88df8a44c48b5fd72.' +
        'E8VDix4gtYX_cYw5q62FWhOrTdgTN2_W5hbymL689dY'
    )
  })

  it('creates a token Modal can verify with the shared secret', () => {
    const token = createModalToken('s3cret', '1.2.3.4', 1000)
    const [expiresAt, nonce, ipHash, signature] = token.split('.')

    expect(Number(expiresAt)).toBe(1000 + MODAL_TOKEN_TTL_SECONDS)
    expect(nonce).toMatch(/^[0-9a-f]{32}$/)
    expect(ipHash).toBe(hashIp('1.2.3.4'))
    expect(signature).toBe(
      createHmac('sha256', 's3cret').update(`${expiresAt}.${nonce}.${ipHash}`).digest('base64url')
    )
  })

  it('uses a new nonce for every token', () => {
    expect(createModalToken('s', 'ip', 1)).not.toBe(createModalToken('s', 'ip', 1))
  })

  it('does not put the raw IP in the token', () => {
    expect(createModalToken('s', '203.0.113.9')).not.toContain('203.0.113.9')
  })

  it('reads the client IP from proxy headers', () => {
    expect(getClientIp(new Headers({ 'x-forwarded-for': '9.9.9.9, 10.0.0.1' }))).toBe('9.9.9.9')
    expect(getClientIp(new Headers({ 'x-real-ip': '8.8.8.8' }))).toBe('8.8.8.8')
    expect(getClientIp(new Headers())).toBe('unknown')
  })

  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['unknown', 'unknown'],
    ['not:an:address', 'not:an:address'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2'],
    ['2001:DB8:0001:0002:FFFF:ffff:ffff:ffff', '2001:db8:1:2'],
    ['2001:db8::1', '2001:db8:0:0'],
    ['2001:db8:1::', '2001:db8:1:0'],
    ['::1', '0:0:0:0'],
    ['fe80::a:b:c:d%eth0', 'fe80:0:0:0'],
    ['::ffff:1.2.3.4', '1.2.3.4'],
    ['::FFFF:0102:0304', '1.2.3.4'],
    ['0:0:0:0:0:ffff:203.0.113.255', '203.0.113.255'],
    ['64:ff9b::1.2.3.4', '64:ff9b:0:0'],
  ])('counts %s as %s', (ip, counted) => {
    expect(rateLimitAddress(ip)).toBe(counted)
  })

  it('gives one hash to a whole IPv6 /64, and to IPv4 the same hash as before', () => {
    expect(hashIp('2001:db8:1:2::1')).toBe(hashIp('2001:db8:1:2:9:8:7:6'))
    expect(hashIp('2001:db8:1:2::1')).not.toBe(hashIp('2001:db8:1:3::1'))
    expect(hashIp('::ffff:203.0.113.7')).toBe(hashIp('203.0.113.7'))
    expect(hashIp('203.0.113.7')).toBe('1512ed403c7a58f88df8a44c48b5fd72')
  })

  it('treats a missing or blank secret as not configured', () => {
    vi.stubEnv('MODAL_TOKEN_SECRET', '  ')
    expect(getModalTokenSecret()).toBeNull()
    vi.stubEnv('MODAL_TOKEN_SECRET', 'abc')
    expect(getModalTokenSecret()).toBe('abc')
  })
})
