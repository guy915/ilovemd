import { cn } from '@/lib/classNames'

/** The site logo, in the colours of light or dark mode. The link around it carries the name. */
export default function Logo({ className }: { className?: string }) {
  const size = cn('h-auto', className)
  return (
    <>
      {/* next/image gains nothing for an SVG. The hidden one is not loaded, thanks to loading="lazy". */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.svg" alt="" width={120} height={33} loading="lazy" className={cn('block dark:hidden', size)} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-dark.svg" alt="" width={120} height={33} loading="lazy" className={cn('hidden dark:block', size)} />
    </>
  )
}
