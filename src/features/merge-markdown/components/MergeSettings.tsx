import Button from '@/components/common/Button'
import { InfoIcon } from '@/components/common/icons'
import { useLogs } from '@/features/diagnostics/LogContext'
import { formatFileSize } from '@/lib/format'
import { MERGE_LIMITS } from '../limits'
import type { MergeOptions, SeparatorStyle } from '../types'

interface MergeSettingsProps {
  fileCount: number
  totalSize: number
  options: MergeOptions
  onOptionsChange: (options: MergeOptions) => void
  onClearAll: () => void
}

const SEPARATORS: { value: SeparatorStyle; label: string; log: string }[] = [
  { value: 'newline', label: 'An empty line', log: 'newline' },
  { value: 'page-break', label: 'A line across the page (---)', log: 'page break' },
]

const OPTION = 'flex min-h-9 cursor-pointer items-center gap-3 pointer-coarse:min-h-11'
const OPTION_INPUT = 'size-4.5 shrink-0'

/** What the merged file looks like */
export function MergeSettings({ fileCount, totalSize, options, onOptionsChange, onClearAll }: MergeSettingsProps) {
  const { addLog } = useLogs()

  return (
    <>
      <p className="flex gap-3 rounded-lg bg-accent-soft p-4 text-sm leading-5 text-ink">
        <InfoIcon className="size-5 text-accent-ink" />
        Drag the files, or use their arrows, to change the order.
      </p>

      <label className={OPTION}>
        <input
          type="checkbox"
          checked={options.addHeaders}
          onChange={(e) => {
            onOptionsChange({ ...options, addHeaders: e.target.checked })
            addLog('info', `File headers ${e.target.checked ? 'enabled' : 'disabled'}`)
          }}
          className={OPTION_INPUT}
        />
        File names as headings
      </label>

      <fieldset>
        <legend className="mb-1 font-semibold">Between files</legend>
        {SEPARATORS.map(({ value, label, log }) => (
          <label key={value} className={OPTION}>
            <input
              type="radio"
              name="separator"
              value={value}
              checked={options.separator === value}
              onChange={() => {
                onOptionsChange({ ...options, separator: value })
                addLog('info', `Separator changed to: ${log}`)
              }}
              className={OPTION_INPUT}
            />
            {label}
          </label>
        ))}
      </fieldset>

      <div className="flex items-center justify-between gap-2 border-t border-line pt-4 text-sm text-muted">
        <p>{fileCount} of {MERGE_LIMITS.MAX_FILES} files, {formatFileSize(totalSize)}</p>
        <Button onClick={onClearAll} variant="quiet" size="small" className="whitespace-nowrap">Clear all</Button>
      </div>
    </>
  )
}
