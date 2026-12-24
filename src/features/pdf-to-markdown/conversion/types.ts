import type { MarkerOptions, MarkerPollResponse } from '@/lib/marker/types'

/** The outcome of one successful conversion */
export interface ConvertedPdf {
  markdown: string
  /** Extracted images by file name. Blobs, because the browser can keep those outside its memory. */
  images: Record<string, Blob>
  /** What is not perfect about the result */
  warning?: string
}

/** One submitted PDF */
export interface ConversionJob {
  /** With this, `resume` finds the job again after a reload */
  url: string
  /** Check the job once. Throws if the check itself fails; a failed job is a normal response. */
  poll(signal?: AbortSignal): Promise<MarkerPollResponse>
  /** Ask the service to stop the job (only where the service supports it) */
  cancel?(): Promise<void>
}

/** A place where PDFs are converted. Everything that differs between free and paid mode is here. */
export interface ConversionService {
  mode: 'free' | 'paid'
  /** Name shown in error messages, for example "Conversion failed on Modal" */
  name: string
  /** How long to wait after a submit before the first status check */
  initialDelayMs: number
  /** Check faster than usual for the first part of a job, where the service allows it */
  quickChecks?: { intervalMs: number; phaseMs: number }
  submit(file: File, options: MarkerOptions, signal?: AbortSignal): Promise<ConversionJob>
  /** A job that was submitted earlier */
  resume(url: string): ConversionJob
  /** How a run is spread over this service */
  batch: BatchPolicy
}

export interface BatchPolicy {
  /** Most files converted at the same time */
  maxConcurrent: number
  /** Extra attempts to submit a file after a failure that may be temporary */
  maxRetries: number
}
