import { useEffect, useRef } from 'react'
import Button from '@/components/common/Button'
import type { MarkdownFile } from '../types'
import { LazyMarkdownPreview } from './LazyMarkdownPreview'

/** One file at reading size */
export function PreviewDialog({ file, onClose }: { file: MarkdownFile; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)

  // showModal gives the focus trap, Escape, and focus back to the card on close
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-label={`Preview of ${file.file.name}`}
      onClose={onClose}
      // Only a press on the backdrop has the dialog itself as its target
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      className="m-auto max-h-[90dvh] w-[min(52rem,calc(100vw-1.5rem))] rounded-xl bg-surface text-ink shadow-2xl backdrop:bg-black/60"
    >
      <div className="flex max-h-[90dvh] flex-col">
        <div className="flex items-center justify-between gap-4 border-b border-line py-2 pl-5 pr-2">
          <p className="min-w-0 truncate font-medium" title={file.file.name}>{file.file.name}</p>
          <Button variant="quiet" size="small" onClick={() => ref.current?.close()}>Close</Button>
        </div>
        <div tabIndex={0} role="region" aria-label="File content" className="overflow-y-auto overscroll-contain p-5 sm:p-8">
          <LazyMarkdownPreview content={file.content} large />
        </div>
      </div>
    </dialog>
  )
}
