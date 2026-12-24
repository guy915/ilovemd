'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { TOOLS } from '@/lib/site'
import { useLogs } from '@/features/diagnostics/LogContext'
import DiagnosticPanel from '@/features/diagnostics/DiagnosticPanel'
import { CloseIcon, MenuIcon } from '@/components/common/icons'
import Logo from '@/components/common/Logo'
import ToolIcon from '@/components/common/ToolIcon'
import ThemeToggle from './ThemeToggle'

const LINK = 'flex h-15 items-center rounded-lg px-3 text-sm font-medium uppercase whitespace-nowrap text-ink hover:text-accent-ink aria-[current=page]:text-accent-ink -outline-offset-3'
const ROW = 'flex min-h-12 items-center gap-3 rounded-lg px-3 font-medium text-ink hover:bg-sunken aria-[current=page]:text-accent-ink'

export default function Header() {
  const { addLog } = useLogs()
  const pathname = usePathname()
  const menu = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    addLog('info', 'Header component mounted - Page loaded')
  }, [addLog])

  /** The tools, in the header or in the menu of a phone */
  const links = (className: string, inMenu: boolean) =>
    TOOLS.map(({ href, title, icon }) => (
      <Link
        key={href}
        href={href}
        aria-current={pathname === href ? 'page' : undefined}
        onClick={() => {
          addLog('info', `Navigation clicked: ${title}`, { href })
          if (inMenu) menu.current?.close()
        }}
        className={className}
      >
        {inMenu && <ToolIcon name={icon} className="size-7" />}
        {title}
      </Link>
    ))

  return (
    <header className="sticky top-0 z-50 h-15 border-b border-line bg-surface">
      <div className="flex h-full items-center gap-2 pl-1 pr-2 sm:gap-3 nav:px-6">
        <button
          type="button"
          aria-label="Menu"
          onClick={() => menu.current?.showModal()}
          className="grid size-11 shrink-0 place-items-center rounded-lg text-ink nav:hidden"
        >
          <MenuIcon className="size-6" />
        </button>
        <Link
          href="/"
          aria-label="iLoveMD"
          className="shrink-0 rounded-sm py-3"
          onClick={() => addLog('info', 'Logo clicked - Navigating to home')}
        >
          <Logo className="w-26 sm:w-29.75" />
        </Link>
        <DiagnosticPanel />
        <nav aria-label="Main" className="ml-3 flex gap-3 max-nav:hidden lg:gap-6">
          {links(LINK, false)}
        </nav>
        <ThemeToggle className="ml-auto" />
      </div>

      <dialog
        ref={menu}
        aria-label="Menu"
        className="menu-panel m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto overscroll-contain bg-surface px-5 pb-10 pt-2 text-ink"
      >
        <button
          type="button"
          aria-label="Close the menu"
          onClick={() => menu.current?.close()}
          className="ml-auto grid size-11 place-items-center rounded-lg"
        >
          <CloseIcon className="size-7" />
        </button>
        <nav aria-label="Menu">
          <h2 className="mb-2 mt-6 px-3 text-sm font-medium uppercase text-muted">Tools</h2>
          {links(ROW, true)}
        </nav>
      </dialog>
    </header>
  )
}
