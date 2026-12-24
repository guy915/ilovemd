import { useState, type ReactNode } from 'react'
import Button from '@/components/common/Button'
import { ArrowLeftIcon, ChevronIcon, DownloadIcon, RetryIcon } from '@/components/common/icons'
import RoundButton from '@/components/tool/RoundButton'
import { NextStep, ResultBar, Stage } from '@/components/tool/Stage'
import { countLabel } from '../countLabel'
import type { RunState } from '../conversion'
import { RunFiles, type RunFilesProps } from './RunFiles'

function headline({ phase, files }: RunState, done: number): string {
  const total = countLabel(files)
  if (phase === 'cancelling') return 'Stopping'
  if (phase === 'running') return `Converting ${total}`
  if (done === files.length) return `${total} converted`
  return done === 0 ? 'Nothing was converted' : `${done} of ${total} converted`
}

function pauseText(pause: NonNullable<RunState['pause']>): string {
  if (pause.reason === 'offline') return 'You are offline. The rest continues when the connection is back.'
  // A short wait is not the hourly limit: the service only wants fewer requests
  if (pause.short) return 'The converter is busy. The rest continues by itself in a moment. Keep this tab open.'
  const time = pause.until && new Date(pause.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return `The hourly limit is reached. The rest continues by itself${time ? ` at ${time}` : ''}. Keep this tab open.`
}

const BANNER = 'mt-5 w-full rounded-xl px-4 py-3'

/** Goes back to the start. Results that were not saved take a second click. */
function ClearButton({ unsaved, onClear }: { unsaved: number; onClear: () => void }) {
  const [asked, setAsked] = useState(false)
  const asks = asked && unsaved > 0
  return (
    <RoundButton
      look="dark"
      large
      label={asks ? `Clear ${unsaved} unsaved ${unsaved === 1 ? 'result' : 'results'}?` : 'Clear results'}
      named={asks}
      icon={<ArrowLeftIcon />}
      onClick={() => (unsaved === 0 || asked ? onClear() : setAsked(true))}
      onBlur={() => setAsked(false)}
    />
  )
}

interface RunViewProps {
  run: RunState & Pick<RunFilesProps, 'sourceOf' | 'excerptOf'>
  downloadStatus: { kind: 'saved' | 'error'; message: string } | null
  onCancel: () => void
  onDownload: () => void
  onDownloadFile: (id: string) => void
  /** Without ids: every file that can be tried again */
  onRetry: (ids?: string[]) => void
  onMerge: () => void
  onClear: () => void
  /** Round buttons that add files to the run */
  pickers: ReactNode
  /** Files that were added to the run and not sent yet */
  added: ReactNode
  settings: ReactNode
  settingsOpen: boolean
}

/** While files are converted, and the results: how it goes, the next step, and every file */
export function RunView({
  run,
  downloadStatus,
  onCancel,
  onDownload,
  onDownloadFile,
  onRetry,
  onMerge,
  onClear,
  pickers,
  added,
  settings,
  settingsOpen,
}: RunViewProps) {
  const { phase, files, pause, notice, restored } = run
  const of = (status: string) => files.filter((file) => file.status === status).length
  const done = of('done')
  const failed = of('failed')
  const settled = done + failed + of('cancelled')
  const active = phase !== 'finished'
  const retryable = files.filter(({ status, canRetry }) => (status === 'failed' || status === 'cancelled') && canRetry).length
  const unsaved = files.filter(({ status, downloaded }) => status === 'done' && !downloaded).length

  const title = headline(run, done)
  const retryText = retryable > 1 ? `Try ${retryable} again` : 'Try again'
  const back = <ClearButton unsaved={unsaved} onClear={onClear} />

  return (
    <Stage
      headline={title}
      below={
        <>
          {added}
          <RunFiles
            files={files}
            phase={phase}
            sourceOf={run.sourceOf}
            excerptOf={run.excerptOf}
            onDownload={onDownloadFile}
            onRetry={(id) => onRetry([id])}
          />
          {/* The key opens it again when a new problem needs it */}
          <details key={String(settingsOpen)} open={settingsOpen} className="group/fold mt-12 w-full max-w-196 rounded-xl bg-surface text-left text-ink shadow-paper">
            <summary className="flex min-h-12 list-none items-center gap-2 rounded-xl px-4 font-medium sm:px-6 [&::-webkit-details-marker]:hidden">
              <ChevronIcon className="size-5 transition-transform duration-200 group-open/fold:rotate-90 motion-reduce:transition-none" />
              Settings for new files and retries
            </summary>
            <div className="grid gap-7 border-t border-line p-4 sm:grid-cols-2 sm:p-6">{settings}</div>
          </details>
        </>
      }
    >
      {active ? (
        <>
          <div aria-hidden="true" className="run-bar">
            {settled > 0 ? <span style={{ width: `${(settled / files.length) * 100}%` }} /> : !pause && <span className="is-waiting" />}
          </div>
          <progress aria-label="Finished files" value={settled} max={files.length} className="sr-only" />
          <p className="mt-4 text-muted">
            {settled} of {files.length} finished{failed > 0 && `, ${failed} not converted`}. Keep this tab open.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {done > 0 && (
              <Button onClick={onDownload}>
                <DownloadIcon />
                {done > 1 ? `Download the ${done} finished` : 'Download the finished one'}
              </Button>
            )}
            <Button variant="secondary" onClick={onCancel} disabled={phase === 'cancelling'}>
              {phase === 'cancelling' ? 'Stopping...' : 'Stop'}
            </Button>
            {pickers}
          </div>
        </>
      ) : (
        <>
          {restored && <p className="mt-2 text-muted">Converted before you reloaded the page.</p>}
          {done > 0 ? (
            <ResultBar label={done > 1 ? `Download all ${done}` : 'Download'} onAction={onDownload} back={back} others={pickers} />
          ) : retryable > 0 ? (
            <ResultBar label={retryText} icon={<RetryIcon className="size-7" />} onAction={() => onRetry()} back={back} others={pickers} />
          ) : (
            <div className="mt-7 flex gap-3">{back}{pickers}</div>
          )}
          {done > 0 && retryable > 0 && (
            <Button variant="secondary" onClick={() => onRetry()} className="mt-4">
              <RetryIcon />
              {retryText}
            </Button>
          )}
        </>
      )}

      <div role="status">
        {downloadStatus && (
          <p className={`mt-3 text-sm ${downloadStatus.kind === 'error' ? 'text-danger' : 'text-success'}`}>{downloadStatus.message}</p>
        )}
      </div>
      {pause && active && <p className={`${BANNER} bg-warning-soft text-warning`}>{pauseText(pause)}</p>}
      {notice && <p className={`${BANNER} bg-danger-soft text-danger`}>{notice}</p>}

      {!active && done > 1 && <NextStep title="Merge them" icon="merge" onClick={onMerge} />}

      {/* Start, each failure and the end are announced. The timers and each finished file are not. */}
      <p className="sr-only" role="status">
        {title}
        {failed > 0 && `, ${failed} not converted`}
        {pause && active && `. ${pauseText(pause)}`}
        {notice && `. ${notice}`}
      </p>
    </Stage>
  )
}
