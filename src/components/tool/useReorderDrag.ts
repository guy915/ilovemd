import { useEffect, useMemo, useState, type DragEvent } from 'react'
import { moveItem } from '@/lib/moveItem'
import { showDragCopy } from './dragCopy'

const REORDER_TYPE = 'application/x-file-reorder'

/** Whether a drag is a card being reordered rather than files being dragged in */
export function isReorderDrag(e: DragEvent): boolean {
  return e.dataTransfer.types.includes(REORDER_TYPE)
}

/** Drag-to-reorder. The drag only previews the new order; it is applied on a drop, anywhere on the page. */
export function useReorderDrag<T>(items: T[], onReorder: (item: T, toIndex: number) => void) {
  const [drag, setDrag] = useState<{ item: T; toIndex: number; over: T | null } | null>(null)

  const orderedItems = useMemo(
    () => (drag ? moveItem(items, drag.item, drag.toIndex) : items),
    [items, drag]
  )

  useEffect(() => {
    if (!drag) return
    // Without this, the browser refuses the drop. On dragenter too: on a new element that comes
    // first, and a quick drop can come before the next dragover.
    const allowDrop = (e: Event) => e.preventDefault()
    const commit = (e: Event) => {
      e.preventDefault()
      onReorder(drag.item, drag.toIndex)
      setDrag(null)
    }
    document.addEventListener('dragenter', allowDrop, true)
    document.addEventListener('dragover', allowDrop, true)
    document.addEventListener('drop', commit, true)
    return () => {
      document.removeEventListener('dragenter', allowDrop, true)
      document.removeEventListener('dragover', allowDrop, true)
      document.removeEventListener('drop', commit, true)
    }
  }, [drag, onReorder])

  /**
   * The dragged card takes the place of the card under the pointer. Once for each time the pointer
   * comes over it: the card can still be under the pointer after the move, and would move back.
   */
  const goTo = (e: DragEvent<HTMLElement>, item: T) => {
    if (!drag || drag.over === item || !isReorderDrag(e)) return
    setDrag({ ...drag, over: item, toIndex: item === drag.item ? drag.toIndex : orderedItems.indexOf(item) })
  }

  const leave = (e: DragEvent<HTMLElement>, item: T) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return // To an element inside the card
    setDrag((current) => (current?.over === item ? { ...current, over: null } : current))
  }

  /** For the card of an item */
  const dragProps = (item: T) => ({
    draggable: true,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      showDragCopy(e)
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData(REORDER_TYPE, 'file')
      setDrag({ item, toIndex: items.indexOf(item), over: item })
    },
    onDragEnter: (e: DragEvent<HTMLElement>) => goTo(e, item),
    onDragOver: (e: DragEvent<HTMLElement>) => goTo(e, item),
    onDragLeave: (e: DragEvent<HTMLElement>) => leave(e, item),
    onDragEnd: () => setDrag(null),
  })

  return { orderedItems, draggedItem: drag?.item ?? null, dragProps }
}
