import { useRef, type ComponentProps } from 'react'
import { CloseIcon } from '@/components/common/icons'
import { DRAGGED_TILE, FileTile, TileButton } from '@/components/tool/FileTile'
import { MoveButtons } from '@/components/tool/MoveButtons'
import { useWasOnScreen } from '@/components/tool/useWasOnScreen'
import { cn } from '@/lib/classNames'
import { formatFileSize } from '@/lib/format'
import type { MarkdownFile } from '../types'
import { LazyMarkdownPreview } from './LazyMarkdownPreview'

interface FileCardProps extends Pick<ComponentProps<'li'>, 'draggable' | 'onDragStart' | 'onDragEnter' | 'onDragOver' | 'onDragLeave' | 'onDragEnd'> {
  markdownFile: MarkdownFile
  isDragged: boolean
  /** 1-based position in the merge order */
  position: number
  total: number
  onOpen: (file: MarkdownFile) => void
  onRemove: (id: string) => void
  onMove: (file: MarkdownFile, toIndex: number) => void
}

/** A file in the merge order: preview, remove, and reordering by drag or with the arrow buttons */
export function FileCard({
  markdownFile,
  isDragged,
  position,
  total,
  onOpen,
  onRemove,
  onMove,
  ...dragProps
}: FileCardProps) {
  const { id, file, content } = markdownFile
  const cardRef = useRef<HTMLLIElement>(null)
  const wasOnScreen = useWasOnScreen(cardRef)

  return (
    <FileTile
      ref={cardRef}
      name={file.name}
      position={position}
      {...dragProps}
      className={cn('cursor-grab', isDragged && DRAGGED_TILE)}
      preview={
        <button
          type="button"
          onClick={() => onOpen(markdownFile)}
          aria-label={`Preview ${file.name}`}
          className="sheet mx-auto block aspect-3/4 w-[92%] sm:w-43 cursor-[inherit] overflow-hidden rounded-xs p-3 pt-6 text-left align-top text-md-ink [--fold:1.1rem] [--sheet-back:var(--page)] [--sheet:var(--md)] focus-visible:outline-white group-hover/tile:[--fold:1.9rem]"
        >
          {/* The name is on the button, and the preview would be read out in full */}
          <span aria-hidden="true" className="block h-full overflow-hidden contain-strict">
            {wasOnScreen && <LazyMarkdownPreview content={content} />}
          </span>
        </button>
      }
      actions={
        <>
          <MoveButtons name={file.name} position={position} total={total} onMove={(toIndex) => onMove(markdownFile, toIndex)} />
          <TileButton
            onClick={() => {
              // The button goes away with the card: keep the focus in the list
              const neighbour = cardRef.current?.nextElementSibling ?? cardRef.current?.previousElementSibling
              onRemove(id)
              neighbour?.querySelector<HTMLElement>('button')?.focus()
            }}
            aria-label={`Remove ${file.name}`}
          >
            <CloseIcon />
          </TileButton>
        </>
      }
    >
      {formatFileSize(file.size)}
    </FileTile>
  )
}
