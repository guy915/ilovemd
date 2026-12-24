import type { CSSProperties } from 'react'
import { ArrowLeftIcon } from '@/components/common/icons'
import RoundButton from '@/components/tool/RoundButton'
import { ResultBar, Stage } from '@/components/tool/Stage'

interface MergeResultProps {
  fileCount: number
  savedText: string
  onDownload: () => void
  onBack: () => void
}

/** After the merge. The files are kept, so that the order can still be changed. */
export function MergeResult({ fileCount, savedText, onDownload, onBack }: MergeResultProps) {
  return (
    <Stage headline={fileCount === 1 ? '1 file saved' : `${fileCount} files merged`}>
      <div aria-hidden="true" className="bundle">
        {[-4, 3, -1.5, 0].map((turn) => <i key={turn} style={{ '--turn': `${turn}deg` } as CSSProperties} />)}
        <b />
      </div>
      <ResultBar
        label="Download again"
        onAction={onDownload}
        back={<RoundButton look="dark" large label="Back to the files" icon={<ArrowLeftIcon />} onClick={onBack} />}
      />
      <p role="status" className="mt-3 min-h-6 text-success">{savedText}</p>
    </Stage>
  )
}
