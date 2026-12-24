import type { MarkdownFile, MergeOptions, SortMode } from './types'

interface OpenBlock {
  isEnd: (line: string) => boolean
  /** The line that closes it */
  close: string
  /** Inside a list item or quote, where the block also ends with its container */
  indent: number
  quoted: boolean
}

/** The fence or HTML block opened by this line, if any (CommonMark) */
function openedBlock(line: string, listIndent: number): OpenBlock | null {
  const match =
    /^( *(?:(?:>|[-+*](?= )|\d{1,9}[.)](?= )) *)*)(`{3,}(?=[^`]*$)|~{3,}|<!--|<(?:pre|script|style|textarea)(?=[\s>]|$))/i.exec(line)
  if (!match) return null
  const [, prefix, marker] = match
  const marked = prefix.trim() !== ''
  const indent = marked ? prefix.length : prefix.length >= listIndent ? listIndent : 0
  // Four or more spaces past the container is indented code, which opens nothing
  if (!marked && prefix.length - indent > 3) return null

  let close = marker
  let isEnd: OpenBlock['isEnd']
  if (marker === '<!--') {
    close = '-->'
    isEnd = (text) => text.includes('-->')
  } else if (marker.startsWith('<')) {
    close = `</${marker.slice(1)}>`
    isEnd = (text) => /<\/(pre|script|style|textarea)>/i.test(text)
  } else {
    // Same character, at least as long, nothing after it
    const closing = new RegExp(`^ {0,3}${marker}${marker[0]}*[ \\t]*$`)
    isEnd = (text) => closing.test(text)
  }
  // An HTML block can end on the line that opens it
  if (marker.startsWith('<') && isEnd(line)) return null
  return { isEnd, close, indent, quoted: prefix.includes('>') }
}

/**
 * The line needed to close a block still open at the end of a file, which would otherwise
 * swallow the files after it. Blocks inside a list item or quote end by themselves.
 */
function missingClose(text: string): string | null {
  if (!/```|~~~|<!--|<(pre|script|style|textarea)/i.test(text)) return null
  let block: OpenBlock | null = null
  let listIndent = 0
  let afterBlank = false

  for (const line of text.split('\n')) {
    const indent = line.search(/\S/)
    if (block) {
      const left: boolean = block.quoted ? !/^ {0,3}>/.test(line) : indent >= 0 && indent < block.indent
      if (!left) {
        const body = block.quoted ? line.replace(/^(?: {0,3}> ?)+/, '') : line.slice(block.indent)
        if (block.isEnd(body)) block = null
        continue
      }
      block = null
    }
    if (indent < 0) {
      afterBlank = true
      continue
    }

    // Track list items, as a fence indented under one belongs to it
    const item = /^ *(?:[-+*]|\d{1,9}[.)])(?: +|$)/.exec(line)
    if (/^ {0,3}([-*_])( *\1){2,} *$/.test(line)) listIndent = 0
    else if (item && indent < listIndent + 4) listIndent = item[0].length
    else if (indent < listIndent && (afterBlank || /^ {0,3}(#{1,6} |```|~~~)/.test(line))) listIndent = 0
    afterBlank = false

    block = openedBlock(line, listIndent)
  }
  return block && !block.quoted && block.indent === 0 ? block.close : null
}

/** A file's text, safe to put next to others */
function selfContained(content: string): string {
  // Not trim(): leading spaces can make the first line a code block
  const text = content.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd()
  const close = missingClose(text)
  return close ? `${text}\n${close}` : text
}

export function mergeMarkdown(files: MarkdownFile[], { separator, addHeaders }: MergeOptions): string {
  return files
    .map(({ file, content }) => {
      const header = addHeaders ? `# ${file.name.replace(/\.(md|markdown)$/i, '')}\n\n` : ''
      return header + selfContained(content)
    })
    .join(separator === 'page-break' ? '\n\n---\n\n' : '\n\n')
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

export function sortFiles(files: MarkdownFile[], mode: SortMode): MarkdownFile[] {
  if (mode === 'none') return [...files]
  const direction = mode === 'alphabetical' ? 1 : -1
  return [...files].sort((a, b) => direction * collator.compare(a.file.name, b.file.name))
}

export function nextSortMode(mode: SortMode): SortMode {
  return mode === 'alphabetical' ? 'reverseAlphabetical' : 'alphabetical'
}
