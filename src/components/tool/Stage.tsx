import type { ReactNode } from 'react'
import { ArrowRightIcon, DownloadIcon } from '@/components/common/icons'
import ToolIcon from '@/components/common/ToolIcon'
import { cn } from '@/lib/classNames'
import type { ToolIconName } from '@/lib/site'
import PaperStack from './PaperStack'

interface StageProps {
  headline: ReactNode
  /** The next step, on the sheet under the headline */
  children: ReactNode
  /** On the desk below the sheet */
  below?: ReactNode
}

/** While a tool works and when it is done: a sheet with one headline and one big button */
export function Stage({ headline, children, below }: StageProps) {
  return (
    <div className="desk relative isolate flex flex-1 flex-col items-center overflow-clip px-4 pb-20 pt-8 text-desk-ink sm:px-6 md:pt-12">
      <span aria-hidden="true" className="desk-light" />
      <PaperStack className="w-full max-w-196" sheetClassName="flex flex-col items-center px-4 pb-8 pt-9 text-center sm:px-10 sm:pb-10">
        <h1 className="px-8 text-2xl leading-8 md:text-[2rem] md:leading-10">{headline}</h1>
        {children}
      </PaperStack>
      {below}
    </div>
  )
}

interface ResultBarProps {
  /** The text of the big button */
  label: string
  onAction: () => void
  /** Replaces the download picture */
  icon?: ReactNode
  /** The round button on the left */
  back?: ReactNode
  /** Round buttons on the right */
  others?: ReactNode
}

/** The big button for the next step, usually the download, with round buttons on both sides */
export function ResultBar({ label, onAction, icon = <DownloadIcon className="size-7" />, back, others }: ResultBarProps) {
  return (
    <div className="mt-7 flex w-full flex-wrap items-center justify-center gap-3">
      {back}
      <button
        type="button"
        onClick={onAction}
        className="flex min-h-20 items-center justify-center gap-3 rounded-xl bg-accent px-8 text-xl font-medium text-white shadow-button transition-[background-color,scale] duration-100 hover:bg-accent-hover active:scale-[0.98] max-sm:order-first max-sm:w-full sm:min-w-82.5 sm:text-2xl"
      >
        {icon}
        {label}
      </button>
      {others && <div className="flex gap-2 sm:flex-col">{others}</div>}
    </div>
  )
}

/** Where the results can go next, under the big button */
export function NextStep({ title, icon, onClick }: { title: string; icon: ToolIconName; onClick: () => void }) {
  return (
    <section aria-label="Continue to" className="mt-7 flex w-full flex-wrap items-center justify-center gap-2 border-t border-line pt-5">
      <p className="mr-2 text-muted">Continue to</p>
      <button type="button" onClick={onClick} className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 font-medium hover:bg-sunken">
        <ToolIcon name={icon} className="size-7" />
        {title}
        <ArrowRightIcon className="size-4 text-muted" />
      </button>
    </section>
  )
}

/** A white card on the desk, such as files that were added and not sent yet */
export function StageCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cn('stage-card mt-8 w-full max-w-196 rounded-xl bg-surface p-4 text-left text-ink shadow-paper sm:p-6', className)}>
      {children}
    </section>
  )
}
