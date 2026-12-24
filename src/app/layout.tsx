import { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { Analytics } from '@vercel/analytics/next'
import './globals.css'
import Header from '@/components/layout/Header'
import Footer from '@/components/layout/Footer'
import ErrorBoundary from '@/components/common/ErrorBoundary'
import { LogProvider } from '@/features/diagnostics/LogContext'
import { BASE_URL } from '@/lib/site'
import { THEME_SCRIPT } from '@/lib/theme'

const sans = localFont({
  src: './fonts/schibsted-grotesk-latin-wght-normal.woff2',
  weight: '400 900',
  variable: '--font-schibsted',
  display: 'swap',
})

const mono = localFont({
  src: './fonts/dm-mono-latin-400-normal.woff2',
  weight: '400',
  variable: '--font-dm-mono',
  display: 'swap',
  preload: false,
})

export const metadata: Metadata = {
  metadataBase: new URL(BASE_URL),
  title: {
    default: 'iLoveMD - PDF to Markdown Converter & Markdown Merger',
    template: '%s | iLoveMD',
  },
  description: 'Convert PDF files to Markdown and merge Markdown files. Free, without an account.',
  authors: [{ name: 'iLoveMD' }],
  creator: 'iLoveMD',
  publisher: 'iLoveMD',
  icons: {
    icon: '/favicon.png',
    shortcut: '/favicon.png',
    apple: '/favicon.png',
  },
  robots: {
    'max-image-preview': 'large',
    'max-snippet': -1,
  },
  verification: {
    google: 'LveIIEZWXDOLICpboq2K5SDSjxoFBoTIHP85aP7DEDg',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#ffffff', // THEME_SCRIPT changes it in dark mode
}

interface RootLayoutProps {
  children: React.ReactNode
}

/**
 * Root layout component
 * Wraps all pages with header, footer, and error boundary
 */
export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex flex-col min-h-dvh">
        <LogProvider>
          <a
            href="#content"
            className="sr-only z-50 rounded-lg bg-accent font-medium text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:px-4 focus:py-3"
          >
            Skip to content
          </a>
          <Header />
          <main id="content" tabIndex={-1} className="flex-1 flex flex-col">
            <ErrorBoundary>
              {children}
            </ErrorBoundary>
          </main>
          <Footer />
        </LogProvider>
        <Analytics />
      </body>
    </html>
  )
}
