import type { ReactNode } from 'react'
import { CloseIcon } from '@/components/common/icons'

/** What went wrong with the files that were added, at the top left. The page goes on behind it. */
export default function Toast({ title, children, onDismiss }: { title: string; children?: ReactNode; onDismiss: () => void }) {
  return (
    <div className="toast fixed left-3 top-18 z-45 flex w-[min(24rem,calc(100vw-1.5rem))] items-start gap-2 rounded-lg bg-danger-soft py-2 pl-4 pr-2 text-left text-danger shadow-card">
      <div className="min-w-0 flex-1 py-1.5 text-sm leading-5 wrap-anywhere">
        <p className="text-base font-semibold">{title}</p>
        {children}
      </div>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-surface pointer-coarse:size-11">
        <CloseIcon />
      </button>
    </div>
  )
}
