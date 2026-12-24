import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/classNames'

const LOOKS = {
  accent: 'bg-accent text-white hover:bg-accent-hover',
  dark: 'bg-night text-night-ink hover:bg-accent-hover',
  /** The same two, for on the blue desk */
  desk: 'bg-accent text-white ring-2 ring-white dark:ring-control hover:bg-accent-hover focus-visible:outline-white focus-visible:outline-offset-4',
  plain: 'bg-surface text-ink hover:bg-sunken focus-visible:outline-white',
}

interface RoundButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** The name of the button. It is also shown next to it while the pointer is there. */
  label: string
  icon: ReactNode
  look?: keyof typeof LOOKS
  large?: boolean
  /** Where the name is shown */
  side?: 'left' | 'below'
  /** Always shows the name, such as for a question */
  named?: boolean
}

/** The round buttons next to the main button and next to the files */
export default function RoundButton({ label, icon, look = 'accent', large, side = 'below', named, className, ...rest }: RoundButtonProps) {
  return (
    <span className={cn('group/round relative inline-flex', className)}>
      <button
        type="button"
        aria-label={label}
        className={cn(
          'grid place-items-center rounded-full shadow-button transition-[background-color,scale] duration-100 active:scale-[0.94] disabled:opacity-50 pointer-coarse:size-11',
          large ? 'size-10.5' : 'size-9',
          LOOKS[look]
        )}
        {...rest}
      >
        {icon}
      </button>
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute z-20 whitespace-nowrap rounded bg-night px-2.5 py-1.5 text-sm font-semibold text-night-ink transition-opacity duration-200',
          !named && 'pointer-coarse:hidden opacity-0 group-has-focus-visible/round:opacity-100 pointer-fine:group-hover/round:opacity-100',
          side === 'left' ? 'right-full top-1/2 mr-2 -translate-y-1/2' : 'left-1/2 top-full mt-2 -translate-x-1/2'
        )}
      >
        {label}
      </span>
    </span>
  )
}
