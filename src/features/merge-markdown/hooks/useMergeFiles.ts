import { useCallback, useEffect, useRef, useState } from 'react'
import { useLogs } from '@/features/diagnostics/LogContext'
import { formatFileSize } from '@/lib/format'
import { takeFiles, takeForMerge } from '@/lib/handoff'
import { moveItem } from '@/lib/moveItem'
import { MERGE_LIMITS } from '../limits'
import { loadFiles, type LoadOptions } from '../loadFiles'
import { nextSortMode, sortFiles } from '../mergeFiles'
import type { MarkdownFile, Notice, SortMode } from '../types'

interface State {
  files: MarkdownFile[]
  sortMode: SortMode
  /** What the last removal took away, until it is undone */
  removed: Removal | null
}

interface Removal {
  /** In list order, with the position each file had */
  entries: { file: MarkdownFile; index: number }[]
  sortMode: SortMode
}

const EMPTY: State = { files: [], sortMode: 'none', removed: null }

/** Put removed files back where they were, as far as the limits allow */
function restore(state: State, removal: Removal) {
  const files = [...state.files]
  const left: MarkdownFile[] = []
  let size = files.reduce((sum, f) => sum + f.file.size, 0)
  for (const { file, index } of removal.entries) {
    if (files.length >= MERGE_LIMITS.MAX_FILES || size + file.file.size > MERGE_LIMITS.MAX_TOTAL_SIZE) {
      left.push(file)
    } else {
      files.splice(index, 0, file)
      size += file.file.size
    }
  }
  // Clear All reset the sort, so bring it back unless new files are there
  const sortMode = state.files.length === 0 ? removal.sortMode : state.sortMode
  return { files: sortMode === 'none' ? files : sortFiles(files, sortMode), sortMode, left }
}

export function useMergeFiles() {
  const [state, setState] = useState(EMPTY)
  const [notice, setNotice] = useState<Notice | null>(null)
  const { addLog } = useLogs()
  // Actions read the ref, so they stay stable and see the latest files after an await
  const stateRef = useRef(state)
  const queue = useRef(Promise.resolve())

  const update = useCallback((change: Partial<State>) => {
    const next = { ...stateRef.current, ...change }
    stateRef.current = next
    setState(next)
  }, [])

  const addFiles = useCallback((selected: File[], options?: LoadOptions) => {
    if (selected.length === 0) return Promise.resolve()
    addLog('info', `${selected.length} file(s) selected for upload`)

    // One upload at a time, so two quick ones cannot pass the limits together
    queue.current = queue.current.then(async () => {
      const { added, notice, readErrors } = await loadFiles(selected, stateRef.current.files, options)
      readErrors.forEach((message) => addLog('error', message))

      if (added.length > 0) {
        const { files, sortMode } = stateRef.current
        const combined = [...files, ...added]
        const next = sortMode === 'none' ? combined : sortFiles(combined, sortMode)
        update({ files: next })
        addLog('success', `${added.length} file(s) added successfully`, {
          totalFiles: next.length,
          totalSize: formatFileSize(next.reduce((sum, f) => sum + f.file.size, 0))
        })
      }

      if (notice) {
        addLog('error', `${notice.messages.length} file(s) failed validation`, { errors: notice.messages })
      }
      setNotice(notice)
    }).catch((error: unknown) => {
      // A rejected queue would silently ignore every later upload
      addLog('error', `Failed to add files: ${error instanceof Error ? error.message : 'Unknown error'}`)
      setNotice({ title: 'The files were not added:', messages: ['Something went wrong. Please try again.'] })
    })
    return queue.current
  }, [addLog, update])

  // Files sent over from the PDF or home page. Taking them empties the hand-over, so they are added once.
  useEffect(() => {
    const images = new Map<File, Record<string, Blob>>()
    const converted = takeForMerge().map((handed) => {
      const file = new File([handed.content], handed.name, { type: 'text/markdown' })
      if (handed.images) images.set(file, handed.images)
      return file
    })
    // One call, so that one notice covers both
    void addFiles([...converted, ...takeFiles('merge')], { images })
  }, [addFiles])

  const removeFile = useCallback((id: string) => {
    const { files, sortMode } = stateRef.current
    const index = files.findIndex((f) => f.id === id)
    if (index === -1) return
    addLog('info', `Removed file: ${files[index].file.name}`)
    update({
      files: files.filter((f) => f.id !== id),
      removed: { entries: [{ file: files[index], index }], sortMode }
    })
  }, [addLog, update])

  const reorderFile = useCallback((file: MarkdownFile, toIndex: number) => {
    const { files } = stateRef.current
    const next = moveItem(files, file, toIndex)
    if (next === files) return
    // A manual order replaces the sort, so later uploads must not re-sort
    update({ files: next, sortMode: 'none' })
    addLog('info', 'Reordered files', {
      from: file.file.name,
      fromPosition: files.indexOf(file) + 1,
      toPosition: toIndex + 1
    })
  }, [addLog, update])

  const toggleSort = useCallback(() => {
    const { files, sortMode } = stateRef.current
    const mode = nextSortMode(sortMode)
    update({ files: sortFiles(files, mode), sortMode: mode })
    addLog('info', `Sort mode changed to: ${mode}`)
  }, [addLog, update])

  const clearAll = useCallback(() => {
    const { files, sortMode } = stateRef.current
    if (files.length === 0) return
    addLog('info', `Cleared all ${files.length} file(s)`)
    update({ ...EMPTY, removed: { entries: files.map((file, index) => ({ file, index })), sortMode } })
    setNotice(null)
  }, [addLog, update])

  const undo = useCallback(() => {
    const removal = stateRef.current.removed
    if (!removal) return
    update({ removed: null })
    // After any upload still loading, which counted the limits without these files
    queue.current = queue.current.then(() => {
      const { files, sortMode, left } = restore(stateRef.current, removal)
      update({ files, sortMode })
      addLog('info', `Restored ${removal.entries.length - left.length} file(s)`)
      if (left.length > 0) {
        const limits = `${MERGE_LIMITS.MAX_FILES} files and ${formatFileSize(MERGE_LIMITS.MAX_TOTAL_SIZE)}`
        setNotice({
          title: 'Not everything was restored:',
          messages: left.map(({ file }) => `${file.name}: Would exceed the limit of ${limits}`)
        })
      }
    })
  }, [addLog, update])

  /** Close the offer to undo */
  const forgetRemoved = useCallback(() => update({ removed: null }), [update])

  const { files, sortMode, removed } = state
  const lastRemoved = removed && { count: removed.entries.length }

  return { files, sortMode, lastRemoved, notice, setNotice, addFiles, removeFile, reorderFile, toggleSort, undo, forgetRemoved, clearAll }
}
