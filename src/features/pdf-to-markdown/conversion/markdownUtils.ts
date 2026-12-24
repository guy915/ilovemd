/**
 * Markdown utility functions for cleaning up and formatting markdown content
 */

import type { PageFormatOption } from '@/lib/marker/types'

/**
 * Clean up markdown from Marker API by trimming whitespace and formatting page markers
 *
 * When paginate option is enabled in Marker API, it produces markers like:
 * {0}------------------------------------------------
 * {1}------------------------------------------------
 * etc.
 *
 * The number is the page's position in the PDF, from 0. With a page range the first marker is
 * not {0} and pages can be skipped.
 *
 * This function:
 * 1. Removes the first marker entirely
 * 2. Replaces the other markers based on pageFormat option:
 *    - 'separators_only': Replaces with "---"
 *    - 'with_numbers': Replaces with the number of the page above and "---", and adds the
 *      last page's number at the end
 *    - 'none': Removes all markers
 * 3. Trims excessive whitespace and normalizes newlines
 *
 * @param markdown - Raw markdown from Marker API
 * @param pageFormat - How to format page markers
 * @returns Cleaned markdown
 *
 * @example
 * // Input: {0}---\n### Title\n\n{1}---\n\nContent
 * // separators_only: ### Title\n\n---\n\nContent
 * // with_numbers: ### Title\n\nPage 1\n\n---\n\nContent\n\nPage 2
 */
export function cleanupPdfMarkdown(
  markdown: string,
  pageFormat: PageFormatOption = 'none'
): string {
  if (!markdown) return ''

  // EXACT pattern: {x}------------------------------------------------ (exactly 48 dashes)
  const pageMarkerPattern = /\{(\d+)\}-{48}/g

  if (pageFormat === 'none') {
    let withoutMarkers = markdown.replace(pageMarkerPattern, '')
    withoutMarkers = collapseBlankLines(withoutMarkers)
    return trimMarkdown(withoutMarkers)
  }

  // Find all markers
  const markers: Array<{ pageNum: number; index: number; length: number }> = []
  let match: RegExpExecArray | null
  pageMarkerPattern.lastIndex = 0

  while ((match = pageMarkerPattern.exec(markdown)) !== null) {
    markers.push({
      pageNum: parseInt(match[1], 10),
      index: match.index,
      length: match[0].length
    })
  }

  if (markers.length === 0) {
    return trimMarkdown(markdown)
  }

  // The page that ends where each marker is. With a page range the markers don't start at 0
  // and can skip pages, so it comes from the marker before. The first marker only opens the
  // first page, unless there is text above it.
  const endedPages = markers.map((marker, i) => {
    if (i > 0) return markers[i - 1].pageNum + 1
    return markdown.slice(0, marker.index).trim() ? marker.pageNum : 0
  })

  let result = markdown

  // Process in reverse to avoid index shifting
  for (let i = markers.length - 1; i >= 0; i--) {
    const marker = markers[i]
    let replacement = ''
    if (endedPages[i] > 0) {
      replacement = pageFormat === 'with_numbers' ? `\n\nPage: ${endedPages[i]}\n\n---\n\n` : '\n\n---\n\n'
    }
    result = result.substring(0, marker.index) + replacement + result.substring(marker.index + marker.length)
  }

  // Normalize excessive whitespace
  result = collapseBlankLines(result)

  // Add final page number
  if (pageFormat === 'with_numbers' && markers.length > 0) {
    const lastPageNum = markers[markers.length - 1].pageNum
    // Ensure we append to a trimmed string to avoid double newlines
    result = trimMarkdown(result)
    result = `${result}\n\nPage: ${lastPageNum + 1}`
  }

  return trimMarkdown(result)
}

/**
 * Collapse runs of blank lines to one blank line, except inside fenced code blocks
 * (``` or ~~~), where blank lines can be meaningful.
 */
function collapseBlankLines(markdown: string): string {
  const lines = markdown.split('\n')
  const output: string[] = []
  let fence: string | null = null
  let blankRun = 0

  for (const line of lines) {
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      if (fence === null) {
        fence = marker
      } else if (marker[0] === fence[0] && marker.length >= fence.length) {
        fence = null
      }
    }

    if (fence === null && line === '') {
      blankRun++
      if (blankRun > 1) continue
    } else {
      blankRun = 0
    }
    output.push(line)
  }

  return output.join('\n')
}

/**
 * Trim empty lines from the beginning and end of markdown content
 *
 * @param markdown - Markdown content to trim
 * @returns Trimmed markdown
 */
function trimMarkdown(markdown: string): string {
  return markdown
    .replace(/^\s+/, '') // Remove leading whitespace
    .replace(/\s+$/, '') // Remove trailing whitespace
}
