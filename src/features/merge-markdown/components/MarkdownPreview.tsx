import { memo } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'

// Module constants so a re-render (every drag step) does not re-parse the markdown
const remarkPlugins = [remarkGfm, remarkMath]
const rehypePlugins = [rehypeKatex]

const components: Components = {
  // Previews show what is in the file. A real link here would leave the page and lose all added files.
  a: ({children}) => <span className="text-accent-ink underline">{children}</span>,
  // Image files are not part of the upload, so show the alt text instead of a broken image
  img: ({alt}) => <span className="italic text-muted">[Image: {alt || 'no description'}]</span>,
}

/** Parsing all of a large file would freeze the page, and a thumbnail has room for about 1,000 characters */
const MAX_LENGTH = { thumbnail: 3_000, large: 200_000 }

/** The start of the content, cut at the end of a line if there is one */
function startOf(content: string, maxLength: number): string {
  const start = content.slice(0, maxLength)
  return start.slice(0, start.lastIndexOf('\n') + 1) || start
}

/** A rendered Markdown file: a thumbnail, or `large` for reading */
export const MarkdownPreview = memo(function MarkdownPreview({ content, large }: { content: string; large?: boolean }) {
  const maxLength = MAX_LENGTH[large ? 'large' : 'thumbnail']
  const isCut = content.length > maxLength

  return (
    <div className={large ? 'markdown' : 'markdown text-[0.4375rem]'}>
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components}>
        {isCut ? startOf(content, maxLength) : content}
      </ReactMarkdown>
      {large && isCut && (
        <p className="text-muted">This preview stops here because the file is long. The merged file has all of it.</p>
      )}
    </div>
  )
})
