import type { CSSProperties } from 'react'
import { CheckIcon, CloseIcon } from '@/components/common/icons'
import type { FileStatus } from '../conversion'
import type { FirstPage } from '../hooks/useFirstPage'

/** The space for a page, in the unit of .page-box */
const WIDTH = 9
const HEIGHT = 12
const A4 = 1 / 1.414

const MARKS: Partial<Record<FileStatus, { colour: string; icon: typeof CheckIcon }>> = {
  done: { colour: 'var(--success)', icon: CheckIcon },
  failed: { colour: 'var(--danger)', icon: CloseIcon },
  cancelled: { colour: 'var(--muted)', icon: CloseIcon },
}

interface PaperPageProps {
  page: FirstPage | null
  status?: FileStatus
  /** The start of the result, for the back */
  markdown?: string
}

/** The first page of a file, with a small mark for its state. When it is done, it shows its Markdown on pink paper. */
export function PaperPage({ page, status = 'queued', markdown }: PaperPageProps) {
  const ratio = page?.ratio ?? A4
  const width = Math.min(WIDTH, HEIGHT * ratio)
  const mark = MARKS[status]
  const working = status === 'uploading' || status === 'converting'
  const height = width / ratio
  // On the lower edge of the page, also when the page is wide
  const markBottom = `calc(${(HEIGHT - height) / 2} * var(--unit) + 0.25rem)`
  const style = {
    width: `calc(${width} * var(--unit))`,
    height: `calc(${height} * var(--unit))`,
    ...(page ? { '--picture': `url("${page.url}")` } : {}),
  } as CSSProperties

  return (
    <span aria-hidden="true" className="page-box">
      <span className={`page is-${status}`} style={style}>
        <span className="page-front">
          <span className={page ? 'page-picture' : 'blank-page'} />
        </span>
        {status === 'done' && <span className="page-back page-in">{markdown}</span>}
      </span>
      {working && <span className="page-mark bg-surface" style={{ bottom: markBottom }}><span className="spinner" /></span>}
      {mark && <span className="page-mark" style={{ bottom: markBottom, background: mark.colour }}><mark.icon className="size-5" /></span>}
    </span>
  )
}
