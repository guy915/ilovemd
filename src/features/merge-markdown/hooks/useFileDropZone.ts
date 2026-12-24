import { DragEvent, useState } from 'react'
import { isReorderDrag } from '@/components/tool/useReorderDrag'
import { useLogs } from '@/features/diagnostics/LogContext'
import { readDroppedFiles } from '@/lib/droppedFiles'
import { isMarkdownFilename, subfolderMessage, type LeftOut } from '../loadFiles'
import type { Notice } from '../types'

interface FileDropZoneOptions {
  addFiles: (files: File[], leftOut?: LeftOut) => Promise<void>
  setNotice: (notice: Notice | null) => void
}

/** Drag and drop on the canvas, for files and folders from outside */
export function useFileDropZone({ addFiles, setNotice }: FileDropZoneOptions) {
  const [isDragging, setIsDragging] = useState(false)
  const { addLog } = useLogs()

  const onDragEnter = (e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!isReorderDrag(e) && !isDragging) {
      setIsDragging(true)
      addLog('info', 'Files dragged over canvas')
    }
  }

  const onDragOver = (e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!isReorderDrag(e)) e.dataTransfer.dropEffect = 'copy'
  }

  const onDragLeave = (e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    // Ignore moves between elements inside the canvas
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false)
  }

  const onDrop = async (e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    if (isReorderDrag(e)) return

    const folders = readDroppedFiles(e.dataTransfer.items, isMarkdownFilename)
    if (folders) {
      const { files, otherFiles, unreadable, subfolders } = await folders
      if (files.length > 0) {
        addLog('info', `${files.length} markdown file(s) from folder(s) dropped`)
        await addFiles(files, { notMarkdown: otherFiles, unreadable, subfolders })
      } else {
        addLog('error', 'No markdown files found in dropped folder(s)')
        setNotice({
          title: 'No files were added:',
          messages: [
            'No Markdown (.md or .markdown) files found in the dropped folder',
            ...unreadable.map((name) => `${name}: Failed to read file`),
            ...(subfolders > 0 ? [subfolderMessage(subfolders)] : []),
          ]
        })
      }
      return
    }

    const files = Array.from(e.dataTransfer.files)
    if (files.length > 0) {
      addLog('info', `${files.length} file(s) dropped on canvas`)
      await addFiles(files)
    }
  }

  return { isDragging, dropZoneProps: { onDragEnter, onDragOver, onDragLeave, onDrop } }
}
