/**
 * Public interface of the conversion engine. The page and its components import only from
 * here; everything else in this folder is internal and free to change.
 */
import type { MarkerOptions } from '@/lib/marker/types'
import { createConversionRun, type RunRequest } from './run'
import { createDatalabService } from './services/datalab'
import { createModalService } from './services/modal'

export { wakeFreeConverter } from './services/modal'
export { createResultsZip, hasImages, withImagePaths } from './conversionZip'
export type { FileResult, FileStatus, RunFile, RunState } from './run'

/** Which converter to use, with the key it needs */
export type ConversionAccess =
  | { mode: 'free'; geminiApiKey: string | null }
  | { mode: 'paid'; apiKey: string }

export function runRequest(access: ConversionAccess, options: MarkerOptions): RunRequest {
  const service = access.mode === 'paid'
    ? createDatalabService(access.apiKey)
    : createModalService(access.geminiApiKey)
  return { service, options }
}

/** The one run of this browser tab */
export const conversionRun = createConversionRun()
