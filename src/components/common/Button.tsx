import { cn } from '@/lib/classNames'
import type { ButtonHTMLAttributes } from 'react'

const VARIANTS = {
  primary: 'bg-accent text-white hover:bg-accent-hover',
  secondary: 'border border-control bg-surface text-ink hover:bg-sunken',
  /** For the less important actions in a row or a panel */
  quiet: 'text-accent-ink hover:bg-accent-soft',
}

const SIZES = {
  normal: 'min-h-11 px-5 py-2.5',
  small: 'rounded-lg min-h-9 px-3 py-1.5 text-sm pointer-coarse:min-h-11',
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS
  size?: keyof typeof SIZES
  /** Disables the button and shows `loadingText` in place of its text */
  loading?: boolean
  loadingText?: string
}

export default function Button({
  children,
  disabled,
  loading,
  variant = 'primary',
  size = 'normal',
  type = 'button',
  className,
  loadingText = 'Processing...',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-[background-color,border-color,color,scale] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50',
        SIZES[size],
        VARIANTS[variant],
        className
      )}
      aria-busy={loading}
      {...rest}
    >
      {loading ? loadingText : children}
    </button>
  )
}
