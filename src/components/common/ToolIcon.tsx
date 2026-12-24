import type { ReactNode } from 'react'
import { cn } from '@/lib/classNames'

import type { ToolIconName } from '@/lib/site'

const BLUE = 'var(--icon-blue)'
const PINK = 'var(--icon-pink)'
const INK = 'var(--icon-pink-ink)'
const WHITE = 'var(--icon-white)'

/** A sheet with the folded corner of the logo, 26 by 30, with its top left corner at x, y */
function Sheet({ x, y, fill, fold, children }: { x: number; y: number; fill: string; fold: string; children?: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path fill={fill} d="M3 0h14l9 9v18a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3V3a3 3 0 0 1 3-3z" />
      <path fill={fold} d="m17 0 9 9h-6a3 3 0 0 1-3-3z" />
      {children}
    </g>
  )
}

const line = (d: string, stroke: string, strokeWidth = 2.6) => (
  <path d={d} fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
)

/** A gap around the front sheet, in the colour of the card */
const GAP = <path d="M17 14h17l12 11v20a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3V17a3 3 0 0 1 3-3z" fill="var(--surface)" />

const DRAWINGS: Record<ToolIconName, ReactNode> = {
  convert: (
    <>
      <Sheet x={2} y={1} fill={BLUE} fold="var(--icon-blue-fold)">{line('M5.5 8h6M5.5 13.5h5', WHITE)}</Sheet>
      {GAP}
      <Sheet x={17} y={16} fill={PINK} fold="var(--icon-pink-fold)">{line('m9.5 12-1.5 11m8-11-1.5 11M6 15.5h14M5.5 20h14', INK, 2.2)}</Sheet>
    </>
  ),
  merge: (
    <>
      <Sheet x={2} y={1} fill={PINK} fold="var(--icon-pink-fold)">{line('M5.5 8h6M5.5 13.5h5', INK)}</Sheet>
      {GAP}
      <Sheet x={17} y={16} fill={BLUE} fold="var(--icon-blue-fold)">{line('M13 13v11m-5.5-5.5h11', WHITE)}</Sheet>
    </>
  ),
}

/** The picture of a tool: what goes in lies behind, what comes out in front */
export default function ToolIcon({ name, className }: { name: ToolIconName; className?: string }) {
  return (
    <svg viewBox="0 0 47 47" className={cn('shrink-0', className)} aria-hidden="true">
      {DRAWINGS[name]}
    </svg>
  )
}
