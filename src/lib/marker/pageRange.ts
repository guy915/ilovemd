/** The "Pages to convert" field. */

const MAX_LENGTH = 200

export type PageRange = { ok: true; value: string } | { ok: false; error: string }

const fail = (error: string): PageRange => ({ ok: false, error })

/**
 * Read page numbers as people type them, from 1, such as "1-5, 8".
 * @returns The 0-based form both conversion services want ("0-4,7"), or '' for all pages
 */
export function parsePageRange(text: string): PageRange {
  if (text.length > MAX_LENGTH) return fail(`The page list is too long (at most ${MAX_LENGTH} characters).`)
  const list = text.trim().replace(/,$/, '')
  if (!text.trim()) return { ok: true, value: '' }

  const ranges: string[] = []
  for (const part of list.split(',')) {
    const match = /^\s*(\d{1,6})\s*(?:[-–]\s*(\d{1,6})\s*)?$/.exec(part)
    if (!match) return fail('Use page numbers and ranges, for example "1-5, 8".')
    const first = Number(match[1])
    const last = Number(match[2] ?? match[1])
    if (first === 0 || last === 0) return fail('Page numbers start at 1.')
    if (last < first) return fail(`The range ${first}-${last} is backwards.`)
    ranges.push(match[2] ? `${first - 1}-${last - 1}` : `${first - 1}`)
  }
  return { ok: true, value: ranges.join(',') }
}
