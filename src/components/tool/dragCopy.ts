import type { DragEvent } from 'react'

/** An empty picture. It must be loaded before a drag starts, or the browser makes its own picture. */
let nothing: HTMLImageElement | undefined
if (typeof window !== 'undefined') {
  nothing = new Image()
  nothing.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
}

/**
 * Shows the card itself under the pointer while it is dragged. The picture that browsers make for
 * a drag is see-through, and the place that the card leaves is empty, so without this the
 * file could not be seen. It goes away by itself when the drag ends.
 */
export function showDragCopy(event: DragEvent<HTMLElement>) {
  const card = event.currentTarget
  const place = card.getBoundingClientRect()
  const start = { x: event.clientX, y: event.clientY }

  const copy = card.cloneNode(true) as HTMLElement
  copy.setAttribute('aria-hidden', 'true')
  copy.removeAttribute('draggable')
  copy.inert = true
  copy.classList.add('drag-copy')
  Object.assign(copy.style, {
    position: 'fixed',
    left: `${place.left}px`,
    top: `${place.top}px`,
    width: `${place.width}px`,
    height: `${place.height}px`,
    color: getComputedStyle(card).color,
  })

  document.body.append(copy)
  if (nothing) event.dataTransfer.setDragImage(nothing, 0, 0)

  const move = ({ clientX, clientY }: MouseEvent) => {
    copy.style.translate = `${clientX - start.x}px ${clientY - start.y}px`
  }
  const end = () => {
    document.removeEventListener('dragover', move, true)
    document.removeEventListener('dragend', end, true)
    document.removeEventListener('drop', end, true)
    copy.remove()
  }
  document.addEventListener('dragover', move, true)
  document.addEventListener('dragend', end, true)
  document.addEventListener('drop', end, true)
}
