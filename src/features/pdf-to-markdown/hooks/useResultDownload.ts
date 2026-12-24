import { useRef, useState } from 'react'
import { useLogs } from '@/features/diagnostics/LogContext'
import { saveFile, SaveError } from '@/lib/download'
import { replaceExtension, safeFileName } from '@/lib/files'
import { conversionRun, createResultsZip, hasImages, type RunState } from '../conversion'

export interface DownloadStatus {
  kind: 'saved' | 'error'
  message: string
}

const MARKDOWN = { mimeType: 'text/markdown', description: 'Markdown files' }
const ZIP = { mimeType: 'application/zip', description: 'ZIP files' }

function failureText(error: unknown): string {
  if (error instanceof SaveError && error.reason === 'disk-full') {
    return 'There is not enough disk space. Free up some space and try again.'
  }
  if (error instanceof SaveError || error instanceof RangeError) {
    return 'The download is too large for browser memory. Download the files one by one.'
  }
  return `The download failed: ${(error as Error).message}`
}

/** Save finished files, also while others are still being converted */
export function useResultDownload({ files, folderName }: RunState) {
  const { addLog } = useLogs()
  const [downloadStatus, setDownloadStatus] = useState<DownloadStatus | null>(null)
  const saving = useRef(false)

  const download = async (ids: string[]) => {
    const results = conversionRun.getResults(ids)
    // One at a time: a second click must not open a second save dialog
    if (results.length === 0 || saving.current) return
    saving.current = true
    setDownloadStatus(null)

    const [first] = results
    const isPlain = results.length === 1 && !hasImages(first.images)
    const stamp = new Date().toISOString().replace(/:/g, '-').split('.')[0]
    const filename = isPlain
      ? first.name
      : results.length === 1
        ? replaceExtension(first.name, 'zip')
        : safeFileName(folderName ? `${folderName}_markdown.zip` : `converted_markdowns_${stamp}.zip`)

    try {
      // Built only now, so a download always has everything that is finished
      const outcome = isPlain
        ? await saveFile(first.markdown, { filename, ...MARKDOWN })
        : await saveFile(() => createResultsZip(results), { filename, ...ZIP })
      if (outcome === 'cancelled') {
        addLog('info', 'User cancelled save dialog')
        return
      }
      addLog('success', outcome === 'saved' ? 'File saved' : 'Download started', { filename, files: results.length })
      setDownloadStatus({
        kind: 'saved',
        message: outcome === 'saved' ? `Saved ${filename}` : `Download started: ${filename}`
      })
      conversionRun.markDownloaded(ids)
    } catch (error) {
      const message = failureText(error)
      addLog('error', message, { filename })
      setDownloadStatus({ kind: 'error', message })
    } finally {
      saving.current = false
    }
  }

  return {
    downloadStatus,
    resetDownload: () => setDownloadStatus(null),
    downloadFile: (id: string) => download([id]),
    downloadAll: () => download(files.filter(file => file.status === 'done').map(file => file.id))
  }
}
