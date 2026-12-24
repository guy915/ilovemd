import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from './route'

const send = (body: string, headers: Record<string, string> = {}) =>
  POST(new NextRequest('https://ilovemd.app/api/client-error', {
    method: 'POST',
    headers: { host: 'ilovemd.app', 'content-type': 'application/json', ...headers },
    body,
  }))

const report = { message: 'TypeError: boom', stack: 'at f\nat g', path: '/help' }

describe('POST /api/client-error', () => {
  const log = vi.fn()

  beforeEach(() => {
    log.mockClear()
    vi.spyOn(console, 'error').mockImplementation(log)
  })
  afterEach(() => vi.restoreAllMocks())

  it('logs one line per report', async () => {
    const response = await send(JSON.stringify(report), { origin: 'https://ilovemd.app' })

    expect(response.status).toBe(204)
    expect(log.mock.calls).toEqual([
      ['Client error: TypeError: boom', JSON.stringify({ path: '/help', stack: 'at f\nat g' })],
    ])
  })

  it('cuts long fields and strips newlines from the message', async () => {
    const body = { message: `a\r\nb${'m'.repeat(400)}`, stack: 's'.repeat(2000), path: 'p'.repeat(300) }

    expect((await send(JSON.stringify(body))).status).toBe(204)

    const [line, rest] = log.mock.calls[0]
    expect(line).toBe(`Client error: a b${'m'.repeat(296)}`)
    expect(JSON.parse(rest)).toEqual({ path: 'p'.repeat(200), stack: 's'.repeat(1500) })
  })

  it('needs no stack', async () => {
    expect((await send('{"message":"m","path":"/"}')).status).toBe(204)
  })

  it.each([
    ['a declared length over 4 KB', '{}', { 'content-length': '5000' }],
    ['an actual length over 4 KB', JSON.stringify({ ...report, stack: 'é'.repeat(2100) }), {}],
  ])('refuses %s', async (_, body, headers) => {
    expect((await send(body, headers as Record<string, string>)).status).toBe(413)
    expect(log).not.toHaveBeenCalled()
  })

  it.each(['nonsense', 'null', '[]', '{"message":1,"path":"/"}', '{"message":"m"}', '{"message":"m","path":"/","stack":{}}'])(
    'refuses the body %s',
    async (body) => {
      expect((await send(body)).status).toBe(400)
      expect(log).not.toHaveBeenCalled()
    }
  )

  it.each(['https://evil.com', 'null'])('refuses the origin %s', async (origin) => {
    expect((await send(JSON.stringify(report), { origin })).status).toBe(403)
    expect(log).not.toHaveBeenCalled()
  })
})
