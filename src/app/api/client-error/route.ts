/** Crashes reported by visitors' browsers, written to the server log (Vercel's runtime errors). */
import { NextRequest, NextResponse } from 'next/server'

const MAX_BODY_BYTES = 4 * 1024

const reject = (status: number) => new NextResponse(null, { status })

const isOwnOrigin = (origin: string, host: string | null) => URL.canParse(origin) && new URL(origin).host === host

export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin')
  if (origin !== null && !isOwnOrigin(origin, request.headers.get('host'))) return reject(403)
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) return reject(413)

  let body: { message?: unknown; stack?: unknown; path?: unknown } | null
  try {
    const text = await request.text()
    if (Buffer.byteLength(text) > MAX_BODY_BYTES) return reject(413)
    body = JSON.parse(text)
  } catch {
    return reject(400)
  }
  const { message, stack = '', path } = body ?? {}
  if (typeof message !== 'string' || typeof stack !== 'string' || typeof path !== 'string') return reject(400)

  // One line: a newline in the message could pass for another log entry
  const line = message.slice(0, 300).replace(/[\r\n\u2028\u2029]+/g, ' ')
  const rest = JSON.stringify({ path: path.slice(0, 200), stack: stack.slice(0, 1500) })
  console.error(`Client error: ${line}`, rest)
  return reject(204)
}
