import { describe, it, expect } from 'vitest'
import { parsePageRange } from './pageRange'

describe('parsePageRange', () => {
  it.each([
    ['', ''],
    ['   ', ''],
    ['1', '0'],
    ['1-5, 8', '0-4,7'],
    ['  1 - 5 ,8  ', '0-4,7'],
    ['1–5', '0-4'],
    ['3-3', '2-2'],
    ['8, 1-2,', '7,0-1'],
    ['999999', '999998'],
  ])('reads %j as %j', (text, value) => {
    expect(parsePageRange(text)).toStrictEqual({ ok: true, value })
  })

  it.each([
    '0', '0-3', '5-1', 'a', '1-b', '1 2', '1,,2', ',', ',1', '-3', '3-', '1-2-3', '1.5',
    '1000000', '1,'.repeat(101),
  ])('rejects %j', (text) => {
    expect(parsePageRange(text)).toStrictEqual({ ok: false, error: expect.stringMatching(/^[A-Z].*\.$/) })
  })
})
