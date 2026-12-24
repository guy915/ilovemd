'use client'

import { useEffect, useMemo, useState } from 'react'
import Button from '@/components/common/Button'
import DropVeil from '@/components/tool/DropVeil'
import { StageCard } from '@/components/tool/Stage'
import Toast from '@/components/tool/Toast'
import ToolStart from '@/components/tool/ToolStart'
import Workspace from '@/components/tool/Workspace'
import { cn } from '@/lib/classNames'
import { MB } from '@/lib/format'
import { takeFiles } from '@/lib/handoff'
import { PDF_LIMITS } from '@/lib/marker/config'
import { CONVERTIBLE_ACCEPT } from '@/lib/marker/fileTypes'
import { parsePageRange } from '@/lib/marker/pageRange'
import { useLogs } from '@/features/diagnostics/LogContext'
import { isLikelyApiKey } from './apiKey'
import { ConversionModeToggle } from './components/ConversionModeToggle'
import { ConversionOptions } from './components/ConversionOptions'
import { PickButton } from './components/PickButton'
import { RunView } from './components/RunView'
import { SelectedTiles } from './components/SelectedTiles'
import { wakeFreeConverter } from './conversion'
import { countLabel } from './countLabel'
import { useApiKeys } from './hooks/useApiKeys'
import { useConversion } from './hooks/useConversion'
import { useConversionMode } from './hooks/useConversionMode'
import { useConversionOptions } from './hooks/useConversionOptions'
import { useFileSelection } from './hooks/useFileSelection'
import { useFullPageDropZone } from './hooks/useFullPageDropZone'

interface PickInfo {
  fromFolder: boolean
  folderName?: string | null
  unreadable?: string[]
  subfolders?: number
}

const TITLE = 'PDF to Markdown'

const convertText = (files: File[]) => (files.length > 1 ? `Convert ${countLabel(files)}` : 'Convert to Markdown')

export default function PdfToMarkdownClient() {
  const { addLog } = useLogs()
  const { mode, setMode, mounted } = useConversionMode()
  const { apiKey, setApiKey, geminiApiKey, setGeminiApiKey, loaded: keysLoaded } = useApiKeys()
  const { options, handleOptionChange } = useConversionOptions()
  const { files, folderName, addFiles, removeFile, moveFile, clearFiles } = useFileSelection()
  const [selectionError, setSelectionError] = useState('')

  // Gemini is an option of free mode only, and needs a plausible key
  const usesGemini = mode === 'free' && options.use_llm && isLikelyApiKey(geminiApiKey)

  const run = useConversion({
    access: mode === 'paid' ? { mode, apiKey } : { mode, geminiApiKey: usesGemini ? geminiApiKey : null },
    options: {
      ...options,
      use_llm: usesGemini,
      // Gemini does these in free mode, so they are off without it
      describe_images: options.describe_images && (mode === 'paid' || usesGemini),
      redo_inline_math: usesGemini && options.redo_inline_math
    },
    savedKeys: useMemo(() => (keysLoaded ? { apiKey, geminiApiKey } : null), [keysLoaded, apiKey, geminiApiKey])
  })

  useEffect(() => {
    if (!keysLoaded) return
    // Never log the key itself
    addLog('info', 'PDF to Markdown page loaded', {
      apiKeyPresent: apiKey.length > 0,
      apiKeyLength: apiKey.length
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addLog, keysLoaded]) // Only run once, when the saved key is known

  const handleFiles = (picked: File[], info: PickInfo) => {
    const problems = [addFiles(picked, info).error]
    if (info.unreadable?.length) problems.push(`Could not read: ${info.unreadable.join(', ')}`)
    if (info.subfolders) problems.push('Subfolders were left out')
    setSelectionError(problems.filter(Boolean).join('. '))
  }
  const handlePick = (picked: File[], fromFolder: boolean) => handleFiles(picked, { fromFolder })

  // Files that were dropped on another page of the site
  useEffect(() => {
    const handedOver = takeFiles('pdf')
    if (handedOver.length > 0) queueMicrotask(() => handleFiles(handedOver, { fromFolder: false }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Only on arrival

  const { showDropOverlay } = useFullPageDropZone({ onFilesDropped: handleFiles })

  const willUseFree = mounted && mode === 'free' && files.length > 0
  useEffect(() => {
    if (willUseFree) void wakeFreeConverter()
  }, [willUseFree])

  const handleClearFiles = () => {
    clearFiles()
    setSelectionError('')
    addLog('info', 'Cleared all selected files')
  }

  const handleConvert = () => {
    run.start(files, folderName)
    // From here on they are in the list of the run
    clearFiles()
    setSelectionError('')
    window.scrollTo({ top: 0 })
  }

  const problem =
    mode === 'paid' && !apiKey.trim() ? 'Enter your Datalab API key, or choose Free.'
    : mode === 'free' && options.use_llm && !usesGemini ? 'Enter your Gemini API key, or turn off Improve with Gemini.'
    : !parsePageRange(options.page_range).ok ? 'Correct the pages to convert.'
    : null

  // Hidden, but with its full size, until the saved settings are known: nothing jumps or flashes
  const settings = (
    <div className={cn('contents', !mounted && 'invisible')}>
      <ConversionModeToggle mode={mode} setMode={setMode} />
      <ConversionOptions
        mode={mode}
        options={options}
        onOptionChange={handleOptionChange}
        datalabKey={apiKey}
        onDatalabKeyChange={setApiKey}
        geminiKey={geminiApiKey}
        onGeminiKeyChange={setGeminiApiKey}
      />
    </div>
  )

  const hasFiles = files.length > 0
  const notices = (
    <>
      <DropVeil show={showDropOverlay && (hasFiles || run.phase !== 'idle')} />
      <div role="alert">
        {selectionError && <Toast title={`${selectionError}.`} onDismiss={() => setSelectionError('')} />}
      </div>
    </>
  )
  const heading = (
    <div className="mb-6 flex min-h-9 items-center gap-3">
      <h2 className="text-base font-medium wrap-anywhere">
        {countLabel(files)}
        {folderName && ` from "${folderName}"`}
      </h2>
      <Button size="small" variant="secondary" onClick={handleClearFiles}>Clear</Button>
    </div>
  )

  if (run.phase !== 'idle') {
    return (
      <>
        {notices}
        <RunView
          run={run}
          downloadStatus={run.downloadStatus}
          onCancel={run.cancel}
          onDownload={run.downloadAll}
          onDownloadFile={run.downloadFile}
          onRetry={run.retry}
          onMerge={run.sendToMerge}
          onClear={run.clear}
          pickers={
            <>
              <PickButton onPick={handlePick}>Add more files</PickButton>
              <PickButton folder onPick={handlePick}>Add a folder</PickButton>
            </>
          }
          added={hasFiles && (
            <StageCard>
              {heading}
              <SelectedTiles files={files} onRemove={removeFile} onMove={moveFile} />
              <Button
                onClick={handleConvert}
                disabled={run.phase === 'cancelling' || !!problem}
                aria-describedby={problem ? 'convert-problem' : undefined}
                className="mt-5 min-h-12 w-full"
              >
                {run.phase === 'finished' ? convertText(files) : 'Add to this conversion'}
              </Button>
              {problem && <p id="convert-problem" className="mt-2 text-sm text-danger">{problem}</p>}
            </StageCard>
          )}
          settings={settings}
          // A rejected key, for example: the correction is made here
          settingsOpen={!!run.notice || (hasFiles && !!problem)}
        />
      </>
    )
  }

  if (!hasFiles) {
    return (
      <>
        {notices}
        <ToolStart
          title={TITLE}
          subtitle="Tables, formulas and images included."
          from="pdf"
          active={showDropOverlay}
          pick="Select PDF files"
          accept={CONVERTIBLE_ACCEPT}
          onFiles={(picked) => picked.length > 0 && handlePick(picked, false)}
          onFolder={(picked) => picked.length > 0 && handlePick(picked, true)}
        >
          <span className="pointer-coarse:hidden">or drop files and folders here. </span>
          PDFs and pictures, up to {PDF_LIMITS.MAX_FILE_SIZE / MB} MB each.
        </ToolStart>
      </>
    )
  }

  return (
    <>
      {notices}
      <Workspace
        title={TITLE}
        tools={
          <>
            <PickButton count={files.length} onPick={handlePick}>Add files</PickButton>
            <PickButton folder onDesk onPick={handlePick}>Add a folder</PickButton>
          </>
        }
        options={settings}
        action={convertText(files)}
        onAction={handleConvert}
        problem={problem}
      >
        <div className="absolute inset-x-4 top-4 sm:inset-x-6">{heading}</div>
        <SelectedTiles files={files} onRemove={removeFile} onMove={moveFile} />
      </Workspace>
    </>
  )
}
