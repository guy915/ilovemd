import { useEffect, useRef, useState } from 'react'
import { DownloadIcon, RetryIcon } from '@/components/common/icons'
import { TILE_LIST } from '@/components/tool/FileTile'
import { cn } from '@/lib/classNames'
import type { FileStatus, RunFile, RunState } from '../conversion'
import { useFirstPage } from '../hooks/useFirstPage'
import { PaperPage } from './PaperPage'

/** The time now, updated every second while `active` */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

/** 83000 -> "1:23" */
function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function statusText(file: RunFile, now: number): string {
  const { status, startedAt, endedAt } = file
  switch (status) {
    case 'queued': return 'Waiting'
    case 'uploading': return startedAt ? `Uploading, ${formatElapsed(now - startedAt)}` : 'Uploading'
    case 'converting': return startedAt ? `Converting, ${formatElapsed(now - startedAt)}` : 'Converting'
    case 'done':
      return (startedAt && endedAt ? `Done in ${formatElapsed(endedAt - startedAt)}` : 'Done') + (file.downloaded ? ', saved' : '')
    case 'failed': return 'Not converted'
    case 'cancelled': return 'Stopped'
  }
}

const BUTTON =
  'mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold shadow-button transition-[background-color,scale] duration-100 active:scale-[0.97] focus-visible:outline-white pointer-coarse:min-h-11'

interface RunTileProps {
  file: RunFile
  source?: File
  markdown?: string
  now: number
  canRetry: boolean
  onDownload: (id: string) => void
  onRetry: (id: string) => void
}

function RunTile({ file, source, markdown, now, canRetry, onDownload, onRetry }: RunTileProps) {
  const box = useRef<HTMLSpanElement>(null)
  const page = useFirstPage(source, box)
  const message = file.error ?? file.warning

  return (
    <li className="file-tile flex w-[calc(50%-0.25rem)] max-w-37 flex-col items-center text-center text-sm leading-5 sm:w-49 sm:max-w-none">
      <span ref={box} data-page className="block w-full"><PaperPage page={page} status={file.status} markdown={markdown} /></span>
      <span className="mt-2.5 line-clamp-2 font-medium wrap-anywhere" title={file.name}>{file.name}</span>
      <span className="block tabular-nums">{statusText(file, now)}</span>
      {message && (
        <p className={cn('mt-1.5 w-full rounded-lg px-2.5 py-1.5 text-left wrap-anywhere', file.error ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning')}>{message}</p>
      )}
      {file.status === 'done' && (
        <button type="button" aria-label={`Download ${file.outputName}`} onClick={() => onDownload(file.id)} className={cn(BUTTON, 'bg-md text-md-ink hover:bg-white')}>
          <DownloadIcon />
          Download
        </button>
      )}
      {canRetry && (
        <button type="button" aria-label={`Try ${file.name} again`} onClick={() => onRetry(file.id)} className={cn(BUTTON, 'bg-surface text-ink hover:bg-sunken')}>
          <RetryIcon />
          Try again
        </button>
      )}
    </li>
  )
}

export interface RunFilesProps {
  files: RunFile[]
  phase: RunState['phase']
  /** The file itself. Not there after a reload. */
  sourceOf: (id: string) => File | undefined
  /** The start of a result */
  excerptOf: (id: string) => string | undefined
  onDownload: (id: string) => void
  onRetry: (id: string) => void
}

/** The files of a run as pages on the desk, each with its state and what can be done with it */
export function RunFiles({ files, phase, sourceOf, excerptOf, onDownload, onRetry }: RunFilesProps) {
  const now = useNow(phase === 'running' || phase === 'cancelling')

  return (
    <ul aria-label="Conversions" className={cn(TILE_LIST, 'mt-12 w-full max-w-300')}>
      {files.map((file) => (
        <RunTile
          key={file.id}
          file={file}
          source={sourceOf(file.id)}
          markdown={file.status === 'done' ? excerptOf(file.id) : undefined}
          now={now}
          canRetry={(file.status === 'failed' || file.status === 'cancelled') && file.canRetry && phase !== 'cancelling'}
          onDownload={onDownload}
          onRetry={onRetry}
        />
      ))}
    </ul>
  )
}
