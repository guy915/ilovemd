import Button from '@/components/common/Button'
import { CloseIcon } from '@/components/common/icons'

interface UndoBarProps {
  count: number
  onUndo: () => void
  onDismiss: () => void
}

/** After removing files: a way back. It floats, so that the files don't move. */
export function UndoBar({ count, onUndo, onDismiss }: UndoBarProps) {
  return (
    <div className="undo-bar">
      <span role="status">{count === 1 ? 'Removed 1 file.' : `Removed ${count} files.`}</span>
      <div className="flex items-center gap-1">
        <Button size="small" variant="secondary" onClick={onUndo}>Undo</Button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="grid size-9 place-items-center rounded-lg transition-opacity hover:opacity-70 pointer-coarse:size-11"
        >
          <CloseIcon />
        </button>
      </div>
    </div>
  )
}
