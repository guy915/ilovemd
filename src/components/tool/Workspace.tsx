'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRightIcon, CloseIcon, GearIcon, PlusIcon } from '@/components/common/icons'
import { cn } from '@/lib/classNames'
import RoundButton from './RoundButton'

interface WorkspaceProps {
  title: string
  /** The files. They scroll with the page. */
  children: ReactNode
  /** The round buttons between the files and the options */
  tools: ReactNode
  options: ReactNode
  action: string
  onAction: () => void
  disabled?: boolean
  /** What to fix before the action works. On a phone, it opens the options. */
  problem?: string | null
  /** Shown above the action, such as what was saved */
  note?: string
}

/**
 * A tool with files in it: files on the left, options on the right, and one big button at the
 * bottom right. On a phone the options slide in over the files, and the button stays in reach.
 */
export default function Workspace({ title, children, tools, options, action, onAction, disabled, problem, note }: WorkspaceProps) {
  const [open, setOpen] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      toggle.current?.querySelector('button')?.focus()
    }
    const closeOutside = (event: Event) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !toggle.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('keydown', closeOnKey)
    document.addEventListener('pointerdown', closeOutside)
    return () => {
      document.removeEventListener('keydown', closeOnKey)
      document.removeEventListener('pointerdown', closeOutside)
    }
  }, [open])

  return (
    <div className="workspace desk relative isolate flex flex-1 [--side:clamp(22rem,32vw,28rem)] max-side:[--side:min(24rem,100vw-4rem)]">
      <span aria-hidden="true" className="desk-light" />
      <div className="relative min-w-0 flex-1 px-4 pb-36 pt-18 text-desk-ink sm:pt-20 max-side:pr-16 side:px-20">
        <h1 className="sr-only">{title}</h1>
        {children}
      </div>

      <div
        ref={toggle}
        className={cn(
          'fixed top-22 z-30 flex flex-col items-center gap-2.5 transition-[right] duration-400 ease-paper side:right-[calc(var(--side)+1.5rem)] side:top-30',
          open ? 'max-side:right-[calc(var(--side)+0.5rem)]' : 'max-side:right-2.5'
        )}
      >
        <RoundButton
          label={open ? 'Close the options' : 'Options'}
          icon={open ? <CloseIcon /> : <GearIcon />}
          look="plain"
          side="left"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="side:hidden"
        />
        {tools}
      </div>

      <aside
        ref={panel}
        aria-label="Options"
        className={cn(
          'options-panel fixed bottom-0 right-0 top-15 z-30 flex w-(--side) flex-col bg-surface shadow-lifted side:sticky side:h-[calc(100dvh-3.75rem)] side:shrink-0',
          open && 'is-open'
        )}
      >
        {/* Read out as the h1 */}
        <p aria-hidden="true" className="flex h-13.75 shrink-0 items-center justify-center border-b border-line px-4 text-lg font-semibold text-ink md:text-[1.375rem]">{title}</p>
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-4 pb-32 pt-4 text-ink side:px-6">{options}</div>
      </aside>

      <div className="fixed inset-x-0 bottom-0 z-40 flex flex-col gap-2 border-t border-line bg-surface px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 max-side:shadow-lifted side:left-auto side:w-(--side) side:px-6 side:pb-6 side:pt-4">
        <p role="status" className="text-center text-sm font-medium text-success empty:hidden">{note}</p>
        {problem && (
          <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            <span id="action-problem">{problem}</span>{' '}
            <button type="button" onClick={() => setOpen(true)} className={cn('font-semibold underline side:hidden', open && 'hidden')}>
              Open the options
            </button>
          </p>
        )}
        <button
          type="button"
          onClick={onAction}
          disabled={disabled || !!problem}
          aria-describedby={problem ? 'action-problem' : undefined}
          className="flex min-h-14 items-center justify-center gap-3 whitespace-nowrap rounded-xl bg-accent px-3 text-lg font-medium text-white shadow-button transition-[background-color,scale] duration-100 hover:bg-accent-hover active:scale-[0.98] disabled:bg-[color-mix(in_srgb,var(--accent)_50%,var(--surface))] md:min-h-16 md:text-xl"
        >
          {action}
          <span aria-hidden="true" className="grid size-6 place-items-center rounded-full border-2 border-current">
            <ArrowRightIcon className="size-3.5 [stroke-width:3]" />
          </span>
        </button>
      </div>
    </div>
  )
}

/** Adds files. The number of files is on its corner. */
export function AddButton({ count, label, onClick }: { count: number; label: string; onClick: () => void }) {
  return (
    <span className="relative">
      <RoundButton look="desk" large label={label} icon={<PlusIcon className="size-7" />} side="left" onClick={onClick} />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -left-2 -top-2 grid h-6.5 min-w-6.5 place-items-center rounded-full border-2 border-white bg-night px-1 text-[0.6875rem] font-semibold tabular-nums leading-none text-night-ink"
      >
        {count}
      </span>
    </span>
  )
}
