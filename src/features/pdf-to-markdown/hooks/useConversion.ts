import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { useLogs } from '@/features/diagnostics/LogContext'
import { formatBytesToMB } from '@/lib/format'
import { offerToMerge } from '@/lib/handoff'
import type { MarkerOptions } from '@/lib/marker/types'
import { conversionRun, runRequest, withImagePaths, type ConversionAccess } from '../conversion'
import { useResultDownload } from './useResultDownload'

interface UseConversionOptions {
  /** Used for new files and for retries, so a retry can use a corrected key or the other mode */
  access: ConversionAccess
  options: MarkerOptions
  /** The keys saved in this browser, for jobs from an earlier visit. Null until they are read. */
  savedKeys: { apiKey: string; geminiApiKey: string } | null
}

/** The run of this tab: its state, and everything the page can do with it */
export function useConversion({ access, options, savedKeys }: UseConversionOptions) {
  const { addLog } = useLogs()
  const router = useRouter()
  const run = useSyncExternalStore(conversionRun.subscribe, conversionRun.getState, conversionRun.getState)
  const { downloadFile, downloadAll, downloadStatus, resetDownload } = useResultDownload(run)

  useEffect(() => conversionRun.setLog(addLog), [addLog])

  const restored = useRef(false)
  useEffect(() => {
    if (!savedKeys || restored.current) return
    restored.current = true
    const { apiKey, geminiApiKey } = savedKeys
    void conversionRun.restore((mode, options) => {
      if (mode === 'free') return runRequest({ mode, geminiApiKey: geminiApiKey || null }, options)
      return apiKey ? runRequest({ mode, apiKey }, options) : null
    })
  }, [savedKeys])

  const start = (files: File[], folderName: string | null) => {
    resetDownload()
    addLog('info', 'Starting conversion', {
      fileCount: files.length,
      totalSize: formatBytesToMB(files.reduce((sum, f) => sum + f.size, 0)),
      options
    })
    conversionRun.start(files, folderName, runRequest(access, options))
  }

  const retry = (ids?: string[]) => {
    addLog('info', 'Retrying files', { files: ids?.length ?? 'all that failed' })
    conversionRun.retry(ids, runRequest(access, options))
  }

  const cancel = useCallback(() => {
    addLog('info', 'User clicked cancel button')
    conversionRun.cancel()
  }, [addLog])

  const clear = () => {
    resetDownload()
    conversionRun.clear()
  }

  const sendToMerge = () => {
    offerToMerge(conversionRun.getResults().map(withImagePaths))
    router.push('/merge-markdown')
  }

  return { ...run, start, retry, cancel, clear, sendToMerge, sourceOf: conversionRun.getSource, excerptOf: conversionRun.getExcerpt, downloadFile, downloadAll, downloadStatus }
}
