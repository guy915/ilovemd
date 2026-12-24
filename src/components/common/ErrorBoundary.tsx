'use client'

import { Component, ReactNode, ErrorInfo } from 'react'
import Button from '@/components/common/Button'
import { reportError } from '@/features/diagnostics/capture/report'
import { useLogs } from '@/features/diagnostics/LogContext'

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
  errorInfo: ErrorInfo | null
}

interface ErrorBoundaryClassProps {
  children: ReactNode
  onError?: (error: Error, errorInfo: ErrorInfo) => void
}

class ErrorBoundaryClass extends Component<ErrorBoundaryClassProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryClassProps) {
    super(props)
    this.state = { hasError: false, error: null, errorInfo: null }
  }

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    if (this.props.onError) {
      this.props.onError(error, errorInfo)
    }

    console.error('Error caught by ErrorBoundary:', error, errorInfo)

    this.setState({
      error,
      errorInfo
    })
  }

  handleReset = (): void => {
    this.setState({ hasError: false, error: null, errorInfo: null })
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-16 sm:px-6">
          <h2 className="mb-4 text-4xl leading-none sm:text-5xl">Something went wrong</h2>
          <p className="text-lg text-muted">
            This page stopped working. Try again, or start over from the home page.
          </p>

          {this.state.error && (
            <details className="mt-5">
              <summary className="text-sm text-muted">Error details</summary>
              <pre className="mt-2 max-h-40 overflow-auto rounded-xl bg-sunken p-3 text-xs">
                {this.state.error.toString()}
                {this.state.errorInfo && this.state.errorInfo.componentStack}
              </pre>
            </details>
          )}

          <div className="mt-8 flex flex-wrap gap-3">
            <Button onClick={this.handleReset}>Try again</Button>
            {/* A full page load on purpose: after a crash, client-side navigation would keep the broken state */}
            {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination */}
            <Button variant="secondary" onClick={() => { window.location.href = '/' }}>Go to the home page</Button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

interface ErrorBoundaryProps {
  children: ReactNode
}

export default function ErrorBoundary({ children }: ErrorBoundaryProps) {
  const { addLog } = useLogs()

  const handleError = (error: Error, errorInfo: ErrorInfo) => {
    reportError(error, String(error))
    addLog('error', 'React Component Error', {
      error: error?.toString(),
      errorName: error?.name,
      errorMessage: error?.message,
      componentStack: errorInfo?.componentStack?.split('\n').slice(0, 10).join('\n') || 'No component stack',
      stack: error?.stack?.split('\n').slice(0, 8).join('\n') || 'No stack trace',
      url: typeof window !== 'undefined' ? window.location.href : 'Unknown',
      timestamp: new Date().toISOString()
    })
  }

  return (
    <ErrorBoundaryClass onError={handleError}>
      {children}
    </ErrorBoundaryClass>
  )
}
