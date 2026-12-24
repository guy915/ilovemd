'use client'
import Link from 'next/link'
import { useEffect } from 'react'
import { useLogs } from '@/features/diagnostics/LogContext'
import { useHydrated } from '@/lib/useHydrated'

/**
 * Custom 404 Not Found page
 * Displayed when user navigates to a non-existent route
 */
export default function NotFound() {
  const { addLog } = useLogs()
  // Read the path on the client only. This page is prerendered at build time,
  // where the path is "/_not-found", so rendering it during SSR causes a hydration mismatch.
  const hydrated = useHydrated()
  const pathname = hydrated ? window.location.pathname : null

  useEffect(() => {
    if (!pathname) return
    addLog('error', '404 - Page not found', {
      pathname: pathname || 'unknown',
      timestamp: new Date().toISOString()
    })
  }, [addLog, pathname])

  const handleGoHome = () => {
    addLog('info', '404 page: Go Home button clicked')
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-16 text-center sm:px-6">
      {/* A lost page */}
      <svg aria-hidden="true" viewBox="0 0 120 150" className="mx-auto mb-8 h-40 -rotate-6 drop-shadow-lg">
        <path fill="var(--surface)" d="M8 0h74l38 38v104a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8V8a8 8 0 0 1 8-8z" />
        <path fill="var(--md)" d="m82 0 38 38H90a8 8 0 0 1-8-8z" />
        <text x="60" y="100" textAnchor="middle" fontSize="40" fontWeight="700" fill="var(--accent-ink)">404</text>
      </svg>
      <h1 className="mb-2 text-[1.75rem] leading-9 text-ink md:text-[2.625rem] md:leading-13">This page doesn&apos;t exist</h1>
      <p className="text-muted">The address may be mistyped, or the page was moved.</p>

      {pathname && <p className="mt-4 break-all rounded-xl bg-sunken p-3 font-mono text-sm text-ink">{pathname}</p>}

      <div className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-3">
        <Link
          href="/"
          onClick={handleGoHome}
          className="rounded-xl bg-accent px-5 py-3 font-semibold text-white hover:bg-accent-hover"
        >
          Go to the home page
        </Link>
        <Link href="/help" className="py-3 text-accent-ink underline underline-offset-2 hover:no-underline">
          Get help
        </Link>
      </div>
    </div>
  )
}
