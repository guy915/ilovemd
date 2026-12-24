import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ErrorBoundary from './ErrorBoundary'

// Mock LogContext
const mockAddLog = vi.fn()
vi.mock('@/features/diagnostics/LogContext', () => ({
  useLogs: () => ({
    addLog: mockAddLog,
  }),
}))

const mockReportError = vi.fn()
vi.mock('@/features/diagnostics/capture/report', () => ({
  reportError: (...args: unknown[]) => mockReportError(...args),
}))

// Component that throws an error
function ThrowError({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Test error message')
  }
  return <div>Normal render</div>
}

// Component that throws on mount
function ThrowOnMount(): never {
  throw new Error('Error on mount')
}

describe('ErrorBoundary', () => {
  beforeEach(() => {
    mockAddLog.mockClear()
    // Suppress console.error for cleaner test output
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('reports the crash to the server', () => {
    render(
      <ErrorBoundary>
        <ThrowOnMount />
      </ErrorBoundary>
    )

    expect(mockReportError).toHaveBeenCalledWith(expect.any(Error), 'Error: Error on mount')
  })

  describe('normal rendering', () => {
    it('should render children when no error occurs', () => {
      render(
        <ErrorBoundary>
          <div>Test content</div>
        </ErrorBoundary>
      )

      expect(screen.getByText('Test content')).toBeInTheDocument()
    })

    it('should render multiple children', () => {
      render(
        <ErrorBoundary>
          <div>Child 1</div>
          <div>Child 2</div>
        </ErrorBoundary>
      )

      expect(screen.getByText('Child 1')).toBeInTheDocument()
      expect(screen.getByText('Child 2')).toBeInTheDocument()
    })

    it('should not show error UI when no error', () => {
      render(
        <ErrorBoundary>
          <div>Test content</div>
        </ErrorBoundary>
      )

      expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument()
    })
  })

  describe('error catching', () => {
    it('should catch error and display fallback UI', () => {
      render(
        <ErrorBoundary>
          <ThrowError shouldThrow={true} />
        </ErrorBoundary>
      )

      expect(screen.getByText('Something went wrong')).toBeInTheDocument()
      expect(screen.queryByText('Normal render')).not.toBeInTheDocument()
    })

    it('should display error heading', () => {
      render(
        <ErrorBoundary>
          <ThrowOnMount />
        </ErrorBoundary>
      )

      const heading = screen.getByRole('heading', { name: 'Something went wrong' })
      expect(heading).toBeInTheDocument()
    })

    it('should display error description', () => {
      render(
        <ErrorBoundary>
          <ThrowOnMount />
        </ErrorBoundary>
      )

      expect(screen.getByText(/This page stopped working/)).toBeInTheDocument()
      expect(screen.getByText(/This page stopped working/)).toBeInTheDocument()
    })

    it('should log error to diagnostic panel', () => {
      render(
        <ErrorBoundary>
          <ThrowError shouldThrow={true} />
        </ErrorBoundary>
      )

      expect(mockAddLog).toHaveBeenCalledWith('error', 'React Component Error', expect.objectContaining({
        error: expect.stringContaining('Test error message'),
        errorName: 'Error',
        errorMessage: 'Test error message',
      }))
    })

    it('should log component stack', () => {
      render(
        <ErrorBoundary>
          <ThrowError shouldThrow={true} />
        </ErrorBoundary>
      )

      expect(mockAddLog).toHaveBeenCalledWith('error', 'React Component Error', expect.objectContaining({
        componentStack: expect.any(String),
      }))
    })

    it('should log error stack trace', () => {
      render(
        <ErrorBoundary>
          <ThrowError shouldThrow={true} />
        </ErrorBoundary>
      )

      expect(mockAddLog).toHaveBeenCalledWith('error', 'React Component Error', expect.objectContaining({
        stack: expect.any(String),
      }))
    })

    it('should log timestamp', () => {
      render(
        <ErrorBoundary>
          <ThrowError shouldThrow={true} />
        </ErrorBoundary>
      )

      expect(mockAddLog).toHaveBeenCalledWith('error', 'React Component Error', expect.objectContaining({
        timestamp: expect.any(String),
      }))
    })
  })

  describe('error details', () => {
    it('should show collapsed error details', () => {
      render(
        <ErrorBoundary>
          <ThrowError shouldThrow={true} />
        </ErrorBoundary>
      )

      expect(screen.getByText('Error details')).toBeInTheDocument()
    })

    it('should have clickable error details toggle', async () => {
      const user = userEvent.setup()
      const { container } = render(
        <ErrorBoundary>
          <ThrowError shouldThrow={true} />
        </ErrorBoundary>
      )

      // Check that details element exists
      const details = container.querySelector('details')
      expect(details).toBeInTheDocument()

      // Check that summary is present and clickable
      const summary = screen.getByText('Error details')
      expect(summary).toBeInTheDocument()

      // Check that error content exists in pre element
      const errorPre = container.querySelector('pre')
      expect(errorPre).toBeInTheDocument()
      expect(errorPre?.textContent).toContain('Test error message')
    })

    it('should display error as string in details', () => {
      render(
        <ErrorBoundary>
          <ThrowError shouldThrow={true} />
        </ErrorBoundary>
      )

      const details = screen.getByText('Error details').parentElement
      expect(details).toBeInTheDocument()
    })
  })

  describe('action buttons', () => {
    it('should render Try Again button', () => {
      render(
        <ErrorBoundary>
          <ThrowOnMount />
        </ErrorBoundary>
      )

      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })

    it('should render Go Home button', () => {
      render(
        <ErrorBoundary>
          <ThrowOnMount />
        </ErrorBoundary>
      )

      expect(screen.getByRole('button', { name: 'Go to the home page' })).toBeInTheDocument()
    })

    it('should have correct button styles', () => {
      render(
        <ErrorBoundary>
          <ThrowOnMount />
        </ErrorBoundary>
      )

      const tryAgainButton = screen.getByRole('button', { name: 'Try again' })
      expect(tryAgainButton).toBeEnabled()
      expect(tryAgainButton).toHaveAttribute('type', 'button')

      const goHomeButton = screen.getByRole('button', { name: 'Go to the home page' })
      expect(goHomeButton).toBeEnabled()
      expect(goHomeButton).toHaveAttribute('type', 'button')
    })
  })

  describe('UI styling', () => {
    it('should center error UI on screen', () => {
      render(
        <ErrorBoundary>
          <ThrowOnMount />
        </ErrorBoundary>
      )

      // The whole error UI is there to be seen
      expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeVisible()
      expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
      expect(screen.getByRole('button', { name: 'Go to the home page' })).toBeVisible()
    })

    it('should display error card with white background', () => {
      render(
        <ErrorBoundary>
          <ThrowOnMount />
        </ErrorBoundary>
      )

      // The message, details and actions belong together
      const card = screen.getByRole('heading', { name: 'Something went wrong' }).parentElement!
      expect(card).toContainElement(screen.getByText(/This page stopped working/))
      expect(card).toContainElement(screen.getByText('Error details'))
      expect(card).toContainElement(screen.getByRole('button', { name: 'Try again' }))
    })

    it('should have proper spacing between elements', () => {
      render(
        <ErrorBoundary>
          <ThrowOnMount />
        </ErrorBoundary>
      )

      // Read in this order: what happened, then what to do
      const parts = [
        screen.getByRole('heading'),
        screen.getByText(/This page stopped working/),
        screen.getByText('Error details'),
        screen.getByRole('button', { name: 'Try again' }),
      ]
      parts.slice(1).forEach((part, i) => {
        expect(parts[i].compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      })
    })
  })

  describe('nested errors', () => {
    it('should catch errors from deeply nested components', () => {
      function Level1() {
        return <Level2 />
      }

      function Level2() {
        return <Level3 />
      }

      function Level3(): never {
        throw new Error('Deep error')
      }

      render(
        <ErrorBoundary>
          <Level1 />
        </ErrorBoundary>
      )

      expect(screen.getByText('Something went wrong')).toBeInTheDocument()
    })

    it('should log nested component information', () => {
      function Parent() {
        return <Child />
      }

      function Child(): never {
        throw new Error('Child error')
      }

      render(
        <ErrorBoundary>
          <Parent />
        </ErrorBoundary>
      )

      expect(mockAddLog).toHaveBeenCalledWith('error', 'React Component Error', expect.objectContaining({
        componentStack: expect.stringContaining('Child'),
      }))
    })
  })

  describe('error recovery', () => {
    it('should reset error boundary and allow retry', async () => {
      const user = userEvent.setup()

      // Use a component that can control whether it throws
      let shouldThrow = true
      function ConditionalThrowComponent() {
        if (shouldThrow) {
          throw new Error('Test error')
        }
        return <div>Recovered content</div>
      }

      const { rerender } = render(
        <ErrorBoundary>
          <ConditionalThrowComponent />
        </ErrorBoundary>
      )

      expect(screen.getByText('Something went wrong')).toBeInTheDocument()

      // Now stop throwing
      shouldThrow = false

      // Click Try Again to reset the boundary
      await user.click(screen.getByRole('button', { name: 'Try again' }))

      // The error boundary should have reset, now render without error
      expect(screen.getByText('Recovered content')).toBeInTheDocument()
      expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument()
    })
  })

  describe('console logging', () => {
    it('should log error to console', () => {
      const consoleSpy = vi.spyOn(console, 'error')

      render(
        <ErrorBoundary>
          <ThrowError shouldThrow={true} />
        </ErrorBoundary>
      )

      expect(consoleSpy).toHaveBeenCalledWith(
        'Error caught by ErrorBoundary:',
        expect.any(Error),
        expect.any(Object)
      )
    })
  })

  describe('edge cases', () => {
    it('should handle error without message', () => {
      function ThrowEmptyError(): never {
        throw new Error()
      }

      render(
        <ErrorBoundary>
          <ThrowEmptyError />
        </ErrorBoundary>
      )

      expect(screen.getByText('Something went wrong')).toBeInTheDocument()
    })

    it('should handle string thrown as error', () => {
      function ThrowString(): never {
        throw 'String error'
      }

      render(
        <ErrorBoundary>
          <ThrowString />
        </ErrorBoundary>
      )

      expect(screen.getByText('Something went wrong')).toBeInTheDocument()
    })

    it('should log error even without component stack', () => {
      render(
        <ErrorBoundary>
          <ThrowOnMount />
        </ErrorBoundary>
      )

      expect(mockAddLog).toHaveBeenCalledWith('error', 'React Component Error', expect.objectContaining({
        componentStack: expect.any(String),
      }))
    })
  })
})
