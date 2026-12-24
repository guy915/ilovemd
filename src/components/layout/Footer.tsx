'use client'

import { usePathname } from 'next/navigation'

/** Dark and tall under the home page, and only a line under the tools. A tool with files in it hides it. */
export default function Footer() {
  const home = usePathname() === '/'
  const text = <p>© {new Date().getFullYear()} iLoveMD. Markdown utility tools.</p>

  if (!home) {
    return <footer className="border-t border-line/60 bg-surface/60 px-6 py-3 text-xs leading-5 text-ink">{text}</footer>
  }
  return (
    <footer className="bg-night px-6 py-12 text-sm text-night-ink">
      <div className="mx-auto flex max-w-294.5 flex-wrap items-center justify-between gap-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-dark.svg" alt="" width={120} height={33} loading="lazy" />
        {text}
      </div>
    </footer>
  )
}
