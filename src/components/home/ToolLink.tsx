'use client'

import Link from 'next/link'
import ToolIcon from '@/components/common/ToolIcon'
import { cn } from '@/lib/classNames'
import { useLogs } from '@/features/diagnostics/LogContext'
import type { ToolCard } from '@/lib/site'

/** A page folded in three, that opens onto its pink side */
function FoldArt() {
  return (
    <span className="art art-fold">
      <span className="art-panel"><i /><b /></span>
      <span className="art-panel"><i /><b /></span>
      <span className="art-panel"><i /><b /></span>
    </span>
  )
}

/** Three pages that gather into one pile, and a clip that holds them */
function PileArt() {
  return (
    <span className="art art-pile">
      <span /><span /><span />
      <svg viewBox="0 0 24 60" className="art-clip" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
        <path d="M17 14v30a5.5 5.5 0 0 1-11 0V12a8 8 0 0 1 16 0v34a10.5 10.5 0 0 1-21 0V18" transform="translate(.5 0)" />
      </svg>
    </span>
  )
}

/** A large picture card of one of our tools */
export default function ToolLink({ title, description, href, icon }: ToolCard) {
  const { addLog } = useLogs()
  const merges = href.includes('merge')

  return (
    <Link
      href={href}
      className={cn(
        'tool-link group relative isolate flex min-h-88 flex-col justify-end overflow-hidden rounded-2xl p-6 sm:min-h-104 sm:p-8',
        merges ? 'bg-md text-md-ink' : 'bg-[#2354e6] text-white dark:bg-[#1b3270]'
      )}
      onClick={() => addLog('info', `Tool link clicked: ${title}`, { href, title })}
    >
      <span aria-hidden="true" className="absolute inset-0 -z-10">{merges ? <PileArt /> : <FoldArt />}</span>
      <span className="flex items-center gap-3">
        <span className="grid size-12 place-items-center rounded-xl bg-surface"><ToolIcon name={icon} className="size-8" /></span>
        <span className="block text-2xl font-semibold leading-tight sm:text-3xl">{title}</span>
      </span>
      <span className="mt-3 block max-w-[38ch] text-pretty text-lg leading-snug">{description}</span>
    </Link>
  )
}
