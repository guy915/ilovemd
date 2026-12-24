import { afterEach, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { LogProvider } from '@/features/diagnostics/LogContext'
import { handOffFiles, takeFiles } from '@/lib/handoff'
import { conversionRun } from './conversion'
import PdfToMarkdownClient from './PdfToMarkdownClient'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

afterEach(() => conversionRun.clear())

it('starts with the PDFs that were dropped on the home page', async () => {
  handOffFiles('pdf', [new File(['%PDF-1.4'], 'dropped.pdf', { type: 'application/pdf' })])
  render(<LogProvider><PdfToMarkdownClient /></LogProvider>)

  expect(await screen.findByRole('heading', { name: '1 PDF' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Remove dropped.pdf' })).toBeInTheDocument()
  expect(takeFiles('pdf')).toEqual([])
})
