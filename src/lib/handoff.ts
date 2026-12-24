/**
 * One-time hand-overs between pages, as the tools may not import each other.
 * Held in memory only, so they survive client-side navigation but not a reload.
 */

export interface HandoffFile {
  name: string
  content: string
  /** Keyed by the path used in the content's links, e.g. "report_images/x.png" */
  images?: Record<string, Blob>
}

let pending: HandoffFile[] = []

/** Replaces anything offered earlier and never taken */
export function offerToMerge(files: HandoffFile[]): void {
  pending = [...files]
}

/** Returns the offered files once; a second call gets none (React StrictMode runs effects twice) */
export function takeForMerge(): HandoffFile[] {
  const files = pending
  pending = []
  return files
}

export type Tool = 'pdf' | 'merge'

const dropped: Record<Tool, File[]> = { pdf: [], merge: [] }

/** Raw files for a tool to open with, such as a drop on the home page. Replaces earlier ones. */
export function handOffFiles(tool: Tool, files: File[]): void {
  dropped[tool] = [...files]
}

/** Returns the files handed to the tool once, like takeForMerge */
export function takeFiles(tool: Tool): File[] {
  const files = dropped[tool]
  dropped[tool] = []
  return files
}
