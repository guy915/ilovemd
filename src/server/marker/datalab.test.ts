import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MARKER_CONFIG } from '@/lib/marker/config'
import { buildDatalabForm, pollJob, toPollResponse } from './datalab'

const DEFAULTS = MARKER_CONFIG.DEFAULT_OPTIONS
const CHECK_URL = 'https://www.datalab.to/api/v1/convert/1'
const RESULT_URL = 'https://results.example.com/r.json?signature=secret'

const fields = (options = {}) =>
  Object.fromEntries(buildDatalabForm('datalab://file-1', { ...DEFAULTS, ...options }).entries())

describe('buildDatalabForm', () => {
  it('turns captions off unless descriptions are asked for, and sends no unset options', () => {
    expect(fields()).toStrictEqual({
      file_url: 'datalab://file-1',
      mode: 'balanced',
      output_format: 'markdown',
      paginate: 'false',
      disable_image_extraction: 'false',
      disable_image_captions: 'true',
    })
  })

  it('sends the mode, pages from 0, and headers and footers', () => {
    const sent = fields({
      datalab_mode: 'fast',
      page_range: '1-5, 8',
      describe_images: true,
      keep_headers_footers: true,
    })
    expect(sent).toMatchObject({ mode: 'fast', page_range: '0-4,7', disable_image_captions: 'false' })
    expect(JSON.parse(sent.additional_config as string)).toEqual({
      keep_pageheader_in_output: true,
      keep_pagefooter_in_output: true,
    })
  })
})

describe('polling a job', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('downloads a result given as a URL, without the key and without redirects', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ status: 'complete', result_url: RESULT_URL, markdown: null, page_count: 2 }))
      .mockResolvedValueOnce(json({ markdown: '# EU', page_count: 1, success: true }))

    expect(await pollJob(CHECK_URL, 'key')).toMatchObject({ markdown: '# EU', page_count: 2, status: 'complete' })
    const [url, init] = fetchMock.mock.calls[1]
    expect(url).toBe(RESULT_URL)
    expect(init.headers).toBeUndefined()
    expect(init.redirect).toBe('error')
  })

  it.each([
    'http://results.example.com/r',
    'https://127.0.0.1/r',
    'https://0x7f.1/r',
    'https://[::1]/r',
    'https://localhost/r',
    'https://api.localhost./r',
    'https://intranet/r',
    'nonsense',
  ])('refuses to download from %s', async (result_url) => {
    fetchMock.mockResolvedValueOnce(json({ status: 'complete', result_url }))
    await expect(pollJob(CHECK_URL, 'key')).rejects.toMatchObject({ status: 502 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([new Response('gone', { status: 403 }), new Response('not json')])(
    'reports a failed download without repeating the signed URL',
    async (response) => {
      fetchMock.mockResolvedValueOnce(json({ status: 'complete', result_url: RESULT_URL })).mockResolvedValueOnce(response)
      const error = await pollJob(CHECK_URL, 'key').catch((e) => e)
      expect(error).toMatchObject({ status: 502, message: 'Failed to download the result from Marker API' })
      expect(JSON.stringify(error)).not.toContain('secret')
    }
  )
})

describe('toPollResponse', () => {
  const query = new URLSearchParams()
  const complete = (failed_pages: number[], markdown = 'A') => ({
    status: 'complete',
    markdown,
    metadata: { failed_pages },
  })

  it('passes progress_percent on as progress', () => {
    const data = { status: 'processing', progress_percent: 40 }
    expect(toPollResponse(data, query).progress).toBe(40)
  })

  it.each([
    [[], undefined],
    [[2], 'Page 3 could not be read, so it is missing from the result.'],
    [[2, 6], 'Pages 3 and 7 could not be read, so they are missing from the result.'],
    [[0, 2, 6], 'Pages 1, 3 and 7 could not be read, so they are missing from the result.'],
  ])('warns about failed pages %j', (failed, warning) => {
    expect(toPollResponse(complete(failed), query).warning).toBe(warning)
  })

  it('keeps the warning when the result is fetched in parts', () => {
    const response = toPollResponse(complete([0], 'x'.repeat(2_000_000)), query)
    expect(response.markdownParts).toBe(2)
    expect(response.warning).toMatch(/^Page 1 /)
  })
})
