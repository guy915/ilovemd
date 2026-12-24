import { createHash, createHmac, randomBytes } from 'node:crypto'
import { isIPv6 } from 'node:net'

/**
 * Short-lived tokens that let a browser use the free Modal converter.
 *
 * The Modal endpoint is public, so without a token anyone could call it directly
 * and use up the GPU credits. Our server signs each token with a secret shared
 * with Modal (MODAL_TOKEN_SECRET). Modal checks the signature and expiry, accepts
 * each token once, and counts conversions per client IP (per /64 network for IPv6;
 * the IP is stored only as a hash) to enforce rate limits.
 *
 * Token format: "<expiresAtUnix>.<nonce>.<ipHash>.<signature>"
 * The signature is base64url(HMAC-SHA256(secret, "<expiresAtUnix>.<nonce>.<ipHash>")).
 */

/**
 * How long a token is valid. The converter may check it only when the whole PDF has arrived, so
 * a slow upload needs all of this. The converter refuses more than 15 minutes, by its own clock.
 */
export const MODAL_TOKEN_TTL_SECONDS = 14 * 60

/** The shared secret, or null when free-mode protection is not configured. */
export function getModalTokenSecret(): string | null {
  const secret = process.env.MODAL_TOKEN_SECRET?.trim()
  return secret ? secret : null
}

/** Best-effort client IP. On Vercel, x-forwarded-for is set by the platform. */
export function getClientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || headers.get('x-real-ip')?.trim() || 'unknown'
}

/**
 * The part of an address that rate limits count. An IPv6 visitor usually owns a whole /64
 * network, so only its first four groups identify them. Anything else is returned as it is.
 */
export function rateLimitAddress(ip: string): string {
  const address = ip.split('%')[0]
  if (!isIPv6(address)) return ip

  // The URL parser writes every address one way: lower case, no leading zeros, no dotted IPv4
  const [head, tail = ''] = new URL(`http://[${address}]`).hostname.slice(1, -1).split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right]

  // ::ffff:a.b.c.d is an IPv4 visitor
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
    return groups
      .slice(6)
      .flatMap((group) => [parseInt(group, 16) >> 8, parseInt(group, 16) & 255])
      .join('.')
  }
  return groups.slice(0, 4).join(':')
}

export function hashIp(ip: string): string {
  return createHash('sha256').update(`ilovemd:${rateLimitAddress(ip)}`).digest('hex').slice(0, 32)
}

export function createModalToken(
  secret: string,
  ip: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  nonce: string = randomBytes(16).toString('hex')
): string {
  const expiresAt = nowSeconds + MODAL_TOKEN_TTL_SECONDS
  const payload = `${expiresAt}.${nonce}.${hashIp(ip)}`
  const signature = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${signature}`
}
