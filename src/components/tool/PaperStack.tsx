import type { ReactNode } from 'react'
import { cn } from '@/lib/classNames'

interface PaperStackProps {
  children: ReactNode
  /** Files are being dragged over the page: the stack fans out */
  active?: boolean
  /** Behind the stack, such as loose pages */
  behind?: ReactNode
  className?: string
  sheetClassName?: string
}

/** A sheet with a folded corner on more paper. What the visitor does next is on it. */
export default function PaperStack({ children, active, behind, className, sheetClassName }: PaperStackProps) {
  return (
    <div className={cn('drop-stack', active && 'is-open', className)}>
      {active && <p role="status" aria-label="Drop zone active" className="sr-only">Drop them here</p>}
      {behind}
      <div
        className={cn(
          'sheet drop-stack-top rounded-2xl text-ink [--sheet:var(--surface)] [--sheet-back:var(--md)]',
          active ? '[--fold:7rem]' : '[--fold:2.5rem] sm:[--fold:3.25rem]',
          sheetClassName
        )}
      >
        {children}
      </div>
    </div>
  )
}
