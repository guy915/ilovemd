import { useState, useEffect, useRef } from 'react'
import { useLogs } from '@/features/diagnostics/LogContext'
import { readDroppedFiles } from '@/lib/droppedFiles'
import { isConvertibleName } from '@/lib/marker/fileTypes'

/** dragover repeats while a drag is over the page, so this long without one means it left */
const DRAG_TIMEOUT_MS = 1000

interface DropInfo {
  fromFolder: boolean
  folderName: string | null
  /** Names of dropped files and folders that could not be read */
  unreadable: string[]
  /** Folders inside dropped folders; they were not searched */
  subfolders: number
}

interface UseFullPageDropZoneOptions {
  /** Gets every drop, also while disabled, so that it can say why it ignores one */
  onFilesDropped: (files: File[], info: DropInfo) => void
  /** Whether to show the overlay */
  enabled?: boolean
}

/** Dragged text and links are left to the browser */
const carriesFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')

/** Accept files dropped anywhere on the page, with an overlay while they are dragged over it */
export function useFullPageDropZone({ onFilesDropped, enabled = true }: UseFullPageDropZoneOptions) {
  const [dragging, setDragging] = useState(false)
  const { addLog } = useLogs()
  // Reading a folder takes a while: the drop goes to the callback of the latest render
  const callbackRef = useRef(onFilesDropped)
  useEffect(() => {
    callbackRef.current = onFilesDropped
  })

  useEffect(() => {
    if (dragging && enabled) addLog('info', 'Files dragged over page - showing drop overlay')
  }, [dragging, enabled, addLog])

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      clearTimeout(timeout)
      setDragging(false)
    }

    // No counting of enter and leave: it gets stuck when an element is removed mid-drag.
    // preventDefault: otherwise a dropped PDF opens in place of the page
    const handleDrag = (e: DragEvent) => {
      if (!carriesFiles(e)) return
      e.preventDefault()
      setDragging(true)
      clearTimeout(timeout)
      timeout = setTimeout(stop, DRAG_TIMEOUT_MS)
    }

    // Without a related target the drag left the window, not just one element
    const handleDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) stop()
    }

    const handleDrop = (e: DragEvent) => {
      stop()
      if (!carriesFiles(e)) return
      e.preventDefault()

      // Both must be taken now: the data is gone once this handler returns
      const { items, files } = e.dataTransfer!
      const folders = items ? readDroppedFiles(items, isConvertibleName) : null
      if (folders) {
        void folders.then(({ files, folderName, unreadable, subfolders }) => {
          addLog('info', `Folder drop: ${files.length} file(s) to convert`, { folderName, unreadable, subfolders })
          callbackRef.current(files, { fromFolder: true, folderName, unreadable, subfolders })
        })
      } else if (files.length > 0) {
        addLog('info', `${files.length} file(s) dropped on page`)
        callbackRef.current(Array.from(files), { fromFolder: false, folderName: null, unreadable: [], subfolders: 0 })
      }
    }

    const listeners = { dragenter: handleDrag, dragover: handleDrag, dragleave: handleDragLeave, drop: handleDrop, dragend: stop }
    const entries = Object.entries(listeners)
    entries.forEach(([type, listener]) => document.addEventListener(type, listener as EventListener))
    return () => {
      clearTimeout(timeout)
      entries.forEach(([type, listener]) => document.removeEventListener(type, listener as EventListener))
    }
  }, [addLog])

  return { showDropOverlay: enabled && dragging }
}
