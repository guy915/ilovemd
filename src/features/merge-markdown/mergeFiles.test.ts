import { describe, it, expect } from 'vitest'
import { mergeMarkdown, nextSortMode, sortFiles } from './mergeFiles'
import type { MarkdownFile, SeparatorStyle, SortMode } from './types'

const entry = (name: string, content = ''): MarkdownFile => ({ id: name, file: new File([content], name), content })
const names = (files: MarkdownFile[]) => files.map((f) => f.file.name)

describe('mergeMarkdown', () => {
  const files = [entry('one.md', '\n  first  \n\n'), entry('Two.v2.MARKDOWN', 'second\n')]

  it.each<[SeparatorStyle, boolean, string]>([
    ['newline', true, '# one\n\n  first\n\n# Two.v2\n\nsecond'],
    ['page-break', true, '# one\n\n  first\n\n---\n\n# Two.v2\n\nsecond'],
    ['newline', false, '  first\n\nsecond'],
    ['page-break', false, '  first\n\n---\n\nsecond'],
  ])('%s separator, headers %s', (separator, addHeaders, expected) => {
    expect(mergeMarkdown(files, { separator, addHeaders })).toBe(expected)
  })

  const merged = (first: string) =>
    mergeMarkdown([entry('a.md', first), entry('b.md', 'next')], { separator: 'newline', addHeaders: false })

  it.each([
    ['backtick fence', '```js\nx', '```'],
    ['longer fence, shorter would-be closer', '````\nx\n```', '````'],
    ['tilde fence, backticks inside', '~~~\n```', '~~~'],
    ['closer with text after it', '```\nx\n``` end', '```'],
    ['indented fence', '   ```\nx', '```'],
    ['fence after a list', '- item\n\ntext\n\n```\nx', '```'],
    ['comment', 'text\n\n<!-- to do', '-->'],
    ['comment holding a fence', '<!--\n```', '-->'],
    ['pre block', '<pre>\nx', '</pre>'],
  ])('closes an unclosed %s', (_, content, close) => {
    expect(merged(content)).toBe(`${content}\n${close}\n\nnext`)
  })

  it.each([
    ['closed fence', '```\nx\n```'],
    ['closed by a longer fence', '```\nx\n`````'],
    ['inline code', '```a``` b'],
    ['indented code', 'text\n\n    ```\n    x'],
    ['fence in a list item', '- item\n\n  ```\n  code'],
    ['fence on the list marker line', '1. ```\n   code\n   ```'],
    ['list fence ended by dedent', '- ```\n  code\n\ntext'],
    ['fence in a quote', '> ```\n> code'],
    ['closed comment', '<!-- a -->\ntext'],
    ['comment opened mid-line', 'use <!-- to start one'],
    ['comment marker in a fence', '```\n<!--\n```'],
    ['one-line script', '<script></script>'],
    ['dollar signs', '$$\nx'],
  ])('leaves %s alone', (_, content) => {
    expect(merged(content)).toBe(`${content}\n\nnext`)
  })

  it('normalises line endings', () => {
    expect(merged('one\r\ntwo\r\n```\r\nx\r\n```\r\n')).toBe('one\ntwo\n```\nx\n```\n\nnext')
  })

  it('keeps the indentation of a leading code block', () => {
    expect(merged('\n \t\n    code\n\n')).toBe('    code\n\nnext')
  })

  it('is empty for no files', () => {
    expect(mergeMarkdown([], { separator: 'newline', addHeaders: true })).toBe('')
  })
})

describe('sortFiles', () => {
  const files = ['file10.md', 'File2.md', 'alpha.md'].map((n) => entry(n))

  it.each<[SortMode, string[]]>([
    ['none', ['file10.md', 'File2.md', 'alpha.md']],
    ['alphabetical', ['alpha.md', 'File2.md', 'file10.md']],
    ['reverseAlphabetical', ['file10.md', 'File2.md', 'alpha.md']],
  ])('%s returns a new sorted array', (mode, expected) => {
    const sorted = sortFiles(files, mode)
    expect(names(sorted)).toEqual(expected)
    expect(sorted).not.toBe(files)
  })
})

it.each<[SortMode, SortMode]>([
  ['none', 'alphabetical'],
  ['alphabetical', 'reverseAlphabetical'],
  ['reverseAlphabetical', 'alphabetical'],
])('nextSortMode(%s) is %s', (mode, next) => {
  expect(nextSortMode(mode)).toBe(next)
})
