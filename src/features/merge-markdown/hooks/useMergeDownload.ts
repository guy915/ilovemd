import { useCallback, useRef, useState } from 'react'
import { useLogs } from '@/features/diagnostics/LogContext'
import { SaveError, saveFile } from '@/lib/download'
import { formatFileSize } from '@/lib/format'
import { mergeMarkdown } from '../mergeFiles'
import { buildMergeZip, hasImages, placeImages } from '../mergeZip'
import type { MarkdownFile, MergeOptions, Notice } from '../types'

function failureMessage(error: unknown): string {
  if (error instanceof SaveError && error.reason === 'disk-full') return 'There is not enough disk space.'
  if (error instanceof SaveError || error instanceof RangeError) {
    return 'The merged file is too large for browser memory. Try merging fewer files at once.'
  }
  return 'Something went wrong while saving. Please try again.'
}

/** The Merge button's action, and what it saved last. The action gives true once the file is saved. */
export function useMergeDownload(
  files: MarkdownFile[],
  options: MergeOptions,
  setNotice: (notice: Notice | null) => void
) {
  const { addLog } = useLogs()
  const saving = useRef(false)
  const failed = useRef(false)
  const [savedText, setSavedText] = useState('')

  const mergeAndDownload = useCallback(async (): Promise<boolean> => {
    if (saving.current) return false
    saving.current = true
    setSavedText('')
    try {
      addLog('info', `Merging ${files.length} file(s)`, {
        separator: options.separator,
        headers: options.addHeaders
      })
      const zipped = hasImages(files) ? placeImages(files) : null
      const markdown = mergeMarkdown(zipped?.files ?? files, options)
      // A Blob rather than a string, so that an empty result still downloads
      const blob = new Blob([markdown], { type: 'text/markdown' })
      addLog('success', 'Files merged successfully', {
        totalFiles: files.length,
        outputSize: formatFileSize(blob.size)
      })

      const filename = zipped ? 'merged.zip' : 'merged.md'
      // No await before this: the save dialog only opens straight from a click,
      // so the ZIP is built once the dialog has given its answer
      const result = await saveFile(zipped ? () => buildMergeZip(markdown, zipped.images) : blob, {
        filename,
        mimeType: zipped ? 'application/zip' : 'text/markdown',
        description: zipped ? 'ZIP archive' : 'Markdown file'
      })
      if (result === 'cancelled') {
        addLog('info', 'Save cancelled')
        return false
      }
      addLog('success', 'Merged file downloaded', { filename })
      setSavedText(result === 'saved' ? `Saved ${filename}` : `Download started: ${filename}`)
      if (failed.current) setNotice(null)
      failed.current = false
      return true
    } catch (error) {
      addLog('error', `Failed to merge and download: ${error instanceof Error ? error.message : 'Unknown error'}`)
      failed.current = true
      setNotice({ title: 'The merged file was not saved:', messages: [failureMessage(error)] })
      return false
    } finally {
      saving.current = false
    }
  }, [files, options, setNotice, addLog])

  return { mergeAndDownload, savedText }
}
