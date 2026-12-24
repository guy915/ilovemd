import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { File as NativeFile } from 'node:buffer'
import { createHash, createHmac } from 'node:crypto'
import { NextRequest } from 'next/server'
import { POST } from './route'
import { API_ENDPOINTS, MARKER_CONFIG, PDF_LIMITS } from '@/lib/marker/config'

// The jsdom environment replaces FormData/File with versions that can't round-trip through a
// Request. Restore Node's own so requests are really serialized and parsed.
const NativeFormData = (
  await new Response('a=1', { headers: { 'content-type': 'application/x-www-form-urlencoded' } }).formData()
).constructor as typeof FormData

const UPSTREAM = API_ENDPOINTS.CONVERTER
const ROUTE = 'http://localhost:3000/api/marker/local'
const PDF = `%PDF-1.4\n${'x'.repeat(200)}`
const DEFAULT_FIELDS = {
  output_format: 'markdown',
  paginate: 'false',
  keep_headers_footers: 'false',
  use_llm: 'false',
  disable_image_extraction: 'false',
  describe_images: 'false',
  redo_inline_math: 'false',
}
const SUBMITTED = { request_id: 'req-1', request_check_url: '/status/req-1' }

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('FormData', NativeFormData)
  vi.stubGlobal('File', NativeFile)
  vi.stubEnv('MODAL_TOKEN_SECRET', '')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const pdf = (content = PDF, name = 'doc.pdf', type = 'application/pdf') =>
  new NativeFile([content], name, { type }) as unknown as File

function post(fields: Record<string, string | File> = {}, headers: Record<string, string> = {}) {
  const body = new NativeFormData()
  Object.entries(fields).forEach(([key, value]) => body.append(key, value))
  return POST(new NextRequest(ROUTE, { method: 'POST', body, headers }))
}

async function expectResponse(pending: Promise<Response>, status: number, body: unknown) {
  const response = await pending
  expect({ status: response.status, body: await response.json() }).toStrictEqual({ status, body })
}

const reply = (body: unknown, status = 200) => fetchMock.mockImplementation(async () => Response.json(body, { status }))
const replyText = (text: string, status: number) =>
  fetchMock.mockImplementation(async () => new Response(text, { status }))

const sentForm = (call = 0) => fetchMock.mock.calls[call][1].body as FormData
const sentFields = () => Object.fromEntries([...sentForm().entries()].filter(([key]) => key !== 'file'))

const SUBMIT_MESSAGES = {
  timeout: 'Request timed out. The free conversion service is taking too long to respond. Please try again.',
  connection:
    'Unable to connect to the free conversion service. It may be starting up or temporarily unavailable. Please try again in a minute.',
  dns: 'Unable to resolve free conversion service hostname. Please check your configuration.',
  unknown: 'Network error occurred. Please check your internet connection and try again.',
}

const networkErrors: [string, unknown, keyof typeof SUBMIT_MESSAGES][] = [
  ['AbortError', Object.assign(new Error('aborted'), { name: 'AbortError' }), 'timeout'],
  ['ETIMEDOUT', Object.assign(new Error('x'), { code: 'ETIMEDOUT' }), 'timeout'],
  ['"timed out" message', new Error('request timed out'), 'timeout'],
  ['ECONNREFUSED', Object.assign(new Error('x'), { code: 'ECONNREFUSED' }), 'connection'],
  ['ENOTFOUND', Object.assign(new Error('x'), { code: 'ENOTFOUND' }), 'dns'],
  ['EAI_AGAIN', Object.assign(new Error('x'), { code: 'EAI_AGAIN' }), 'dns'],
  ['unrecognized error', new Error('boom'), 'unknown'],
  // Real fetch failures carry the code on `cause`
  ['fetch failed with cause.code', new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }), 'connection'],
]

describe('POST /api/marker/local', () => {
  describe('validation', () => {
    const invalid: [string, () => Record<string, string | File>, string][] = [
      ['missing file', () => ({}), 'No file provided'],
      ['file sent as a text field', () => ({ file: 'hello' }), 'Only PDF, PNG, JPG and WebP files are accepted'],
      ['no MIME type and no .pdf name', () => ({ file: pdf(PDF, 'doc.txt', '') }), 'Only PDF, PNG, JPG and WebP files are accepted'],
      [
        'a header after the first 1024 bytes',
        () => ({ file: pdf(`${'x'.repeat(1024)}${PDF}`) }),
        'Invalid PDF file format (file does not appear to be a PDF)',
      ],
      ['wrong extension', () => ({ file: pdf(PDF, 'doc.txt') }), 'Only PDF, PNG, JPG and WebP files are accepted'],
      ['empty file', () => ({ file: pdf('') }), 'File is empty. Please upload a PDF or a picture.'],
      ['99 bytes', () => ({ file: pdf('%PDF-'.padEnd(99, 'x')) }), 'File too small to be a valid PDF'],
      [
        'wrong magic bytes',
        () => ({ file: pdf('NOPE'.padEnd(200, 'x')) }),
        'Invalid PDF file format (file does not appear to be a PDF)',
      ],
    ]

    invalid.push(['a PDF with a picture name', () => ({ file: pdf(PDF, 'doc.png', 'image/png') }), 'Invalid picture (file does not appear to be a PNG, JPG or WebP)'])

    it.each(invalid)('rejects %s', async (_name, fields, error) => {
      await expectResponse(post(fields()), 400, { success: false, error })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([
      ['exactly 100 bytes', () => pdf('%PDF-'.padEnd(100, 'x'))],
      ['an upper-case extension', () => pdf(PDF, 'DOC.PDF')],
      ['any MIME type containing "pdf"', () => pdf(PDF, 'doc.pdf', 'text/x-notpdf')],
      ['a small picture', () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'photo.JPG', { type: 'image/jpeg' })],
      ['no MIME type', () => pdf(PDF, 'doc.pdf', '')],
      ['a PDF with another MIME type', () => pdf(PDF, 'doc.pdf', 'text/plain')],
      ['the generic MIME type', () => pdf(PDF, 'doc.pdf', 'application/octet-stream')],
      ['a header that ends at byte 1024', () => pdf(`${'x'.repeat(1019)}${PDF}`)],
    ])('accepts %s', async (_name, file) => {
      reply(SUBMITTED)
      expect((await post({ file: file() })).status).toBe(200)
    })

    // Fakes the size so the test doesn't have to allocate 200MB
    const sized = (size: number) => {
      const file = pdf()
      Object.defineProperty(file, 'size', { value: size })
      const form = new NativeFormData()
      form.get = (key: string) => (key === 'file' ? file : null)
      const request = new NextRequest(ROUTE, { method: 'POST' })
      request.formData = async () => form
      return POST(request)
    }

    it('rejects a file over the limit with 413', async () => {
      await expectResponse(sized(PDF_LIMITS.MAX_FILE_SIZE + 1024 * 1024), 413, {
        success: false,
        error: 'File too large (max 200MB). Your file is 201.00MB',
      })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('accepts a file exactly at the limit', async () => {
      reply(SUBMITTED)
      expect((await sized(PDF_LIMITS.MAX_FILE_SIZE)).status).toBe(200)
    })

    it('rejects invalid option values', async () => {
      const raw = '{"output_format":"xml"}'
      await expectResponse(post({ file: pdf(), options: raw }), 400, {
        success: false,
        error: 'Invalid options format',
        details: { message: "output_format must be 'markdown'", raw },
      })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('rejects a body that is not multipart form data', async () => {
      const request = new NextRequest(ROUTE, { method: 'POST', body: 'nope', headers: { 'content-type': 'text/plain' } })
      await expectResponse(POST(request), 400, {
        success: false,
        error: 'Invalid request format. Failed to parse multipart form data.',
        details: { errorType: 'FORM_PARSE_ERROR' },
      })
    })

    it('rejects bad options JSON and echoes it back', async () => {
      let message = ''
      try {
        JSON.parse('{ bad')
      } catch (error) {
        message = String(error)
      }
      await expectResponse(post({ file: pdf(), options: '{ bad' }), 400, {
        success: false,
        error: 'Invalid options format',
        details: { message, raw: '{ bad' },
      })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([
      ['no key', undefined, '{"use_llm":true}'],
      ['an empty key', '', '{"use_llm":true}'],
      ['a blank key', '   ', '{"use_llm":true}'],
    ])('requires a Gemini key for use_llm: %s', async (_name, key, options) => {
      await expectResponse(post({ file: pdf(), options, ...(key === undefined ? {} : { geminiApiKey: key }) }), 400, {
        success: false,
        error: 'Gemini API key is required when using LLM enhancement in local mode',
      })
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('upstream request', () => {
    beforeEach(() => reply(SUBMITTED))

    it('posts the file to the Modal /marker endpoint', async () => {
      await post({ file: pdf() })
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe(`${UPSTREAM}/marker`)
      expect(init.method).toBe('POST')
      expect(init.headers).toBeUndefined()
      const file = sentForm().get('file') as File
      expect([file.name, file.type, await file.text()]).toEqual(['doc.pdf', 'application/pdf', PDF])
    })

    it.each(['', 'application/octet-stream'])('forwards a file of type %j as a PDF', async (type) => {
      await post({ file: pdf(PDF, 'doc.pdf', type) })
      const file = sentForm().get('file') as File
      expect([file.name, file.type, await file.text()]).toEqual(['doc.pdf', 'application/pdf', PDF])
    })

    const fieldCases: [string, Record<string, string>, Record<string, string>][] = [
      ['defaults', {}, DEFAULT_FIELDS],
      ['empty options string', { options: '' }, DEFAULT_FIELDS],
      ['JSON null options', { options: 'null' }, DEFAULT_FIELDS],
      ['partial options merged', { options: '{"paginate":true}' }, { ...DEFAULT_FIELDS, paginate: 'true' }],
      ['page range sent from 0', { options: '{"page_range":"2-3, 5"}' }, { ...DEFAULT_FIELDS, page_range: '1-2,4' }],
      [
        'Gemini options off without use_llm',
        { options: '{"describe_images":true,"redo_inline_math":true}' },
        DEFAULT_FIELDS,
      ],
      [
        'Gemini options with use_llm',
        { geminiApiKey: 'gk', options: '{"use_llm":true,"describe_images":true,"redo_inline_math":true}' },
        {
          ...DEFAULT_FIELDS, use_llm: 'true', describe_images: 'true', redo_inline_math: 'true',
          api_key: 'gk',
        },
      ],
      [
        'unknown keys and pageFormat ignored',
        { options: '{"langs":"French","redo_inline_math":null,"pageFormat":"x","extra":1}' },
        DEFAULT_FIELDS,
      ],
      ['key ignored without use_llm', { geminiApiKey: 'gk' }, DEFAULT_FIELDS],
      [
        'trimmed key with use_llm',
        { geminiApiKey: '  gk  ', options: '{"use_llm":true}' },
        { ...DEFAULT_FIELDS, use_llm: 'true', api_key: 'gk' },
      ],
      [
        'the Gemini model that older pages send is ignored',
        { geminiApiKey: 'gk', options: '{"use_llm":true,"gemini_model":"gemini-helium"}' },
        { ...DEFAULT_FIELDS, use_llm: 'true', api_key: 'gk' },
      ],
      ['string "false" use_llm sends no key', { geminiApiKey: 'gk', options: '{"use_llm":"false"}' }, DEFAULT_FIELDS],
      ['string "true" booleans converted', { options: '{"paginate":"true"}' }, { ...DEFAULT_FIELDS, paginate: 'true' }],
    ]

    it.each(fieldCases)('sends exactly the expected fields: %s', async (_name, fields, expected) => {
      await post({ file: pdf(), ...fields })
      expect(sentFields()).toStrictEqual(expected)
      expect([...sentForm().keys()]).toHaveLength(Object.keys(expected).length + 1)
    })

    it.each(['', '   '])('sends no token when the secret is %j', async (secret) => {
      vi.stubEnv('MODAL_TOKEN_SECRET', secret)
      await post({ file: pdf() })
      expect(sentForm().has('token')).toBe(false)
    })

    it('adds a signed, single-use token when the secret is set', async () => {
      vi.stubEnv('MODAL_TOKEN_SECRET', '  s3cret  ')
      vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_000_000 })
      await post({ file: pdf() }, { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' })
      await post({ file: pdf() }, { 'x-forwarded-for': '203.0.113.7' })

      const tokens = [0, 1].map((call) => sentForm(call).get('token') as string)
      expect(tokens[0]).not.toBe(tokens[1])
      for (const token of tokens) {
        const parts = token.split('.')
        expect(parts).toHaveLength(4)
        const [expires, nonce, ipHash, signature] = parts
        expect(expires).toBe(String(1_800_000_000 + 840))
        expect(nonce).toMatch(/^[0-9a-f]{32}$/)
        expect(ipHash).toBe(createHash('sha256').update('ilovemd:203.0.113.7').digest('hex').slice(0, 32))
        expect(signature).toBe(
          createHmac('sha256', 's3cret').update(`${expires}.${nonce}.${ipHash}`).digest('base64url')
        )
      }
    })
  })

  describe('upstream response', () => {
    it.each([
      ['relative URL made absolute', '/status/req-1', `${UPSTREAM}/status/req-1`],
      ['absolute URL kept', 'http://localhost:8000/status/req-1', 'http://localhost:8000/status/req-1'],
      ['foreign absolute URL kept', 'https://evil.example/x', 'https://evil.example/x'],
    ])('%s', async (_name, returned, expected) => {
      reply({ request_id: 'req-1', request_check_url: returned, extra: 'dropped' })
      await expectResponse(post({ file: pdf() }), 200, {
        success: true,
        request_id: 'req-1',
        request_check_url: expected,
      })
    })

    it.each(networkErrors)('returns 503 on %s', async (_name, error, errorType) => {
      fetchMock.mockRejectedValue(error)
      await expectResponse(post({ file: pdf() }), 503, {
        success: false,
        error: SUBMIT_MESSAGES[errorType],
        details: { errorType },
      })
    })

    it('aborts after the local submit timeout', async () => {
      const { called } = hangingFetch()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const pending = post({ file: pdf() })
      const signal = await called
      await vi.advanceTimersByTimeAsync(MARKER_CONFIG.TIMEOUTS.LOCAL_SUBMIT_REQUEST_MS - 1)
      expect(signal.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await expectResponse(pending, 503, {
        success: false,
        error: SUBMIT_MESSAGES.timeout,
        details: { errorType: 'timeout' },
      })
    })

    it.each([200, 500])('returns 502 for a non-JSON body (upstream %i)', async (status) => {
      replyText('<html>', status)
      await expectResponse(post({ file: pdf() }), 502, {
        success: false,
        error: 'Received invalid response from local Marker instance. Please ensure Marker is running correctly.',
        details: { httpStatus: status },
      })
    })

    it.each<[string, unknown, number, string[]]>([
      ['unexpected keys', { foo: 1 }, 200, ['foo']],
      ['only success', { success: true }, 200, ['success']],
      ['wrong field types', { request_id: 5 }, 200, ['request_id']],
      ['null', null, 200, []],
      ['a string', 'ok', 200, []],
    ])('returns 502 for a malformed body: %s', async (_name, body, status, receivedKeys) => {
      reply(body, status)
      await expectResponse(post({ file: pdf() }), 502, {
        success: false,
        error: 'Received malformed response from local Marker instance',
        details: { receivedKeys },
      })
    })

    it.each<[number, object, string, object?]>([
      [401, { error: 'Invalid access token.' }, 'Invalid access token.'],
      [429, { error: 'Too many conversions.' }, 'Too many conversions.'],
      [413, { message: 'Too big' }, 'Too big'],
      [400, { error: 'E', message: 'M', request_id: 'r9', secret: 'x' }, 'E', { requestId: 'r9' }],
      [500, { request_id: 'r9' }, 'API error: 500', { requestId: 'r9' }],
      [503, { error: '' }, 'API error: 503'],
      [401, { detail: 'nope' }, 'nope'],
      [422, { detail: [{ msg: 'Field required' }] }, 'Field required'],
      [502, { foo: 1 }, 'API error: 502'],
    ])('passes through upstream %i %j', async (status, body, error, extra) => {
      reply(body, status)
      await expectResponse(post({ file: pdf() }), status, {
        success: false,
        error,
        details: { httpStatus: status, ...extra },
      })
    })

    it.each<[string, object]>([
      ['no check URL', { request_id: 'r' }],
      ['no request id', { request_check_url: '/status/r' }],
      ['only an error', { error: 'bad' }],
    ])('returns 502 when a success response has %s', async (_name, body) => {
      reply(body, 201)
      await expectResponse(post({ file: pdf() }), 502, {
        success: false,
        error: 'Invalid API response format (missing required fields)',
        details: { httpStatus: 200 },
      })
    })

    it('returns a generic 500 on an unexpected error', async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => throwingBody() })
      await expectResponse(post({ file: pdf() }), 500, {
        success: false,
        error: 'An unexpected error occurred while processing your request. Please try again.',
      })
    })
  })
})

/** A fetch that never answers until its signal aborts; `called` resolves with that signal. */
function hangingFetch() {
  let onCall: (signal: AbortSignal) => void
  const called = new Promise<AbortSignal>((resolve) => (onCall = resolve))
  fetchMock.mockImplementation(
    (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        const signal = init.signal as AbortSignal
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
        onCall(signal)
      })
  )
  return { called }
}

/** An upstream body that blows up when read, to reach the catch-all handler. */
function throwingBody() {
  return {
    get error(): string {
      throw new Error('kaboom')
    },
  }
}

it('answers 503 when the site has no converter', async () => {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_CONVERTER_URL', '')
  const { POST: post } = await import('./route')
  const response = await post(new NextRequest(ROUTE, { method: 'POST' }))
  expect(response.status).toBe(503)
  expect(fetchMock).not.toHaveBeenCalled()
})
