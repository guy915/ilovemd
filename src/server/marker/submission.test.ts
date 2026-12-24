import { describe, it, expect } from 'vitest'
import { MARKER_CONFIG } from '@/lib/marker/config'
import { parseOptions, textField } from './submission'

const DEFAULTS = MARKER_CONFIG.DEFAULT_OPTIONS

describe('parseOptions', () => {
  it.each([null, '', 'null', '{}', '{"paginate":null,"page_range":null,"datalab_mode":null,"output_format":null}'])(
    'uses the defaults for %j',
    (raw) => {
      expect(parseOptions(raw)).toStrictEqual(DEFAULTS)
    }
  )

  it.each([
    'paginate', 'keep_headers_footers', 'use_llm', 'disable_image_extraction', 'describe_images', 'redo_inline_math',
  ] as const)(
    'accepts booleans and boolean strings for %s',
    (key) => {
      for (const [value, expected] of [[true, true], ['true', true], [false, false], ['false', false]]) {
        expect(parseOptions(JSON.stringify({ [key]: value }))[key]).toBe(expected)
      }
    }
  )

  it('ignores pageFormat, unknown keys and the options old browser tabs still send', () => {
    expect(parseOptions('{"langs":"French","format_lines":true,"pageFormat":"x","extra":1}')).toStrictEqual(DEFAULTS)
  })

  it('accepts a page range as typed and a Datalab mode', () => {
    expect(parseOptions('{"page_range":"1-5, 8","datalab_mode":"accurate"}')).toStrictEqual({
      ...DEFAULTS,
      page_range: '1-5, 8',
      datalab_mode: 'accurate',
    })
  })

  it('says what is wrong with a page range', () => {
    expect(() => parseOptions('{"page_range":"0"}')).toThrow(
      expect.objectContaining({ status: 400, message: 'Page numbers start at 1.' })
    )
  })

  it.each([
    ['[]', 'options must be a JSON object'],
    ['1', 'options must be a JSON object'],
    ['"a"', 'options must be a JSON object'],
    ['{"paginate":1}', 'paginate must be true or false'],
    ['{"use_llm":"yes"}', 'use_llm must be true or false'],
    ['{"redo_inline_math":""}', 'redo_inline_math must be true or false'],
    ['{"output_format":"html"}', "output_format must be 'markdown'"],
    ['{"datalab_mode":"turbo"}', 'datalab_mode is not supported'],
    ['{"page_range":5}', 'page_range must be a string'],
  ])('rejects %s', (raw, message) => {
    expect(() => parseOptions(raw)).toThrow(
      expect.objectContaining({ status: 400, message: 'Invalid options format', details: { message, raw } })
    )
  })
})

describe('textField', () => {
  it('returns null for a missing field or a file', () => {
    const form = new FormData()
    form.append('file', new Blob(['x']))
    form.append('text', '')
    expect([textField(form, 'file'), textField(form, 'nope'), textField(form, 'text')]).toEqual([null, null, ''])
  })
})
