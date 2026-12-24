import { useRef, useState, type ComponentProps } from 'react'
import { CloseIcon } from '@/components/common/icons'
import { DRAGGED_TILE, FileTile, TILE_LIST, TileButton } from '@/components/tool/FileTile'
import { MoveButtons } from '@/components/tool/MoveButtons'
import { useReorderDrag } from '@/components/tool/useReorderDrag'
import { useSheetMotion } from '@/components/tool/useSheetMotion'
import { cn } from '@/lib/classNames'
import { formatFileSize } from '@/lib/format'
import { useFirstPage } from '../hooks/useFirstPage'
import { PaperPage } from './PaperPage'

const keys = new WeakMap<File, number>()
let lastKey = 0

/** The same key for the same file, also when the files before it are removed */
function keyOf(file: File): number {
  if (!keys.has(file)) keys.set(file, ++lastKey)
  return keys.get(file)!
}

interface TileProps extends Omit<ComponentProps<typeof FileTile>, 'name' | 'preview' | 'children' | 'actions'> {
  file: File
  onRemove: (file: File) => void
  /** Null for a single file */
  order: Omit<ComponentProps<typeof MoveButtons>, 'name'> | null
}

function Tile({ file, onRemove, order, ...rest }: TileProps) {
  const box = useRef<HTMLSpanElement>(null)
  const page = useFirstPage(file, box)
  const pages = page?.pages && `, ${page.pages} ${page.pages === 1 ? 'page' : 'pages'}`

  return (
    <FileTile
      name={file.name}
      preview={<span ref={box} className="block"><PaperPage page={page} /></span>}
      position={order?.position}
      actions={
        <>
          {order && <MoveButtons name={file.name} {...order} />}
          <TileButton onClick={() => onRemove(file)} aria-label={`Remove ${file.name}`}>
            <CloseIcon />
          </TileButton>
        </>
      }
      {...rest}
    >
      {formatFileSize(file.size)}{pages}
    </FileTile>
  )
}

interface SelectedTilesProps {
  files: File[]
  onRemove: (file: File) => void
  onMove: (file: File, toIndex: number) => void
}

/** The files that were added but not converted yet, each with its first page. They convert in this order. */
export function SelectedTiles({ files, onRemove, onMove }: SelectedTilesProps) {
  const list = useRef<HTMLOListElement>(null)
  const { orderedItems, draggedItem, dragProps } = useReorderDrag(files, onMove)
  useSheetMotion(list, orderedItems, draggedItem)
  const [announcement, setAnnouncement] = useState('')
  const total = files.length

  return (
    <>
      <ol ref={list} aria-label="Files to convert" className={TILE_LIST}>
        {orderedItems.map((file, index) => (
          <Tile
            key={keyOf(file)}
            file={file}
            onRemove={onRemove}
            order={total < 2 ? null : {
              position: index + 1,
              total,
              onMove: (toIndex) => {
                onMove(file, toIndex)
                setAnnouncement(`${file.name} is now ${toIndex + 1} of ${total}`)
              },
            }}
            {...(total < 2 ? {} : dragProps(file))}
            className={cn(total > 1 && 'cursor-grab', file === draggedItem && DRAGGED_TILE)}
          />
        ))}
      </ol>
      <p className="sr-only" role="status">{announcement}</p>
    </>
  )
}
