import { useRef, useState } from 'react'
import {
  assignMarkdownNames,
  filterImmediateFolderFiles,
  filterConvertibleFiles,
  getFolderName,
  isSamePick,
  leaveOutFolderPictures
} from '@/lib/files'
import { formatBytesToMB, MB } from '@/lib/format'
import { PDF_LIMITS } from '@/lib/marker/config'
import { stripConvertibleExtension } from '@/lib/marker/fileTypes'
import { moveItem } from '@/lib/moveItem'
import { useLogs } from '@/features/diagnostics/LogContext'

interface Selection {
  files: File[]
  folderName: string | null
  /** Output name of each file, unique even when input names repeat */
  filenameMap: Map<File, string>
}

const EMPTY: Selection = { files: [], folderName: null, filenameMap: new Map() }

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** The PDFs and pictures waiting to be converted. Picks accumulate until cleared. */
export function useFileSelection() {
  const { addLog } = useLogs()
  const [selection, setSelection] = useState(EMPTY)
  // Read by addFiles: a dropped folder can arrive before the previous change has rendered
  const latest = useRef(EMPTY)
  const update = (next: Selection) => {
    latest.current = next
    setSelection(next)
  }

  /** `error` can be set even when files were added: some may have been skipped */
  const addFiles = (
    picked: File[],
    { fromFolder, folderName: droppedName }: { fromFolder: boolean; folderName?: string | null }
  ): { added: boolean; error: string } => {
    const current = latest.current
    const allAccepted = filterConvertibleFiles(picked)
    const topLevel = fromFolder ? filterImmediateFolderFiles(allAccepted) : allAccepted
    let accepted = fromFolder ? leaveOutFolderPictures(topLevel) : topLevel

    // Every problem is named, and none of them holds back the other files
    const problems: string[] = []
    const inSubfolders = allAccepted.length - topLevel.length
    const pictures = topLevel.length - accepted.length
    const failed = () => ({ added: false, error: problems.join('. ') })

    if (accepted.length === 0) {
      addLog('error', 'No PDFs or pictures in selection')
      problems.push('No PDFs or pictures found in selection')
    }
    if (inSubfolders > 0) problems.push(`${count(inSubfolders, 'file')} in subfolders ${inSubfolders === 1 ? 'was' : 'were'} left out`)
    if (pictures > 0) problems.push(`${count(pictures, 'picture')} next to the PDFs ${pictures === 1 ? 'was' : 'were'} left out`)
    if (accepted.length === 0) return failed()

    const repeats = accepted.filter(file => current.files.some(selected => isSamePick(selected, file)))
    if (repeats.length > 0) {
      accepted = accepted.filter(file => !repeats.includes(file))
      addLog('info', 'Skipped files that were already selected', { files: repeats.map(f => f.name) })
      problems.push(`Skipped ${count(repeats.length, 'file')} already selected`)
    }

    // Reject files the converter would refuse before uploading them
    const maxMB = Math.round(PDF_LIMITS.MAX_FILE_SIZE / MB)
    const tooLarge = accepted.filter(f => f.size > PDF_LIMITS.MAX_FILE_SIZE)
    if (tooLarge.length > 0) {
      addLog('error', 'Skipped files over the size limit', { files: tooLarge.map(f => f.name), maxMB })
      const names = tooLarge.map(f => `"${f.name}" (${formatBytesToMB(f.size)})`).join(', ')
      problems.push(`Skipped ${tooLarge.length === 1 ? 'a file' : 'files'} over ${maxMB} MB: ${names}`)
    }
    const empty = accepted.filter(f => f.size === 0)
    if (empty.length > 0) {
      addLog('error', 'Skipped empty files', { files: empty.map(f => f.name) })
      const names = empty.map(f => `"${f.name}"`).join(', ')
      problems.push(`Skipped ${empty.length === 1 ? 'an empty file' : 'empty files'}: ${names}`)
    }
    accepted = accepted.filter(f => f.size > 0 && f.size <= PDF_LIMITS.MAX_FILE_SIZE)
    if (accepted.length === 0) return failed()

    const folderName = fromFolder ? droppedName ?? getFolderName(accepted[0]) : null
    addLog('info', `Adding ${accepted.length} file(s)`, {
      total: picked.length,
      accepted: accepted.length,
      fromFolder,
      folderName,
      previousCount: current.files.length,
      excludedSubfolderFiles: inSubfolders
    })

    const filenameMap = assignMarkdownNames(accepted, current.filenameMap)
    for (const file of accepted) {
      const name = filenameMap.get(file)
      if (name !== `${stripConvertibleExtension(file.name)}.md`) {
        addLog('info', `Renamed output: "${file.name}" → "${name}"`)
      }
    }

    update({
      files: [...current.files, ...accepted],
      // Files from more than one pick have no single folder name
      folderName: current.files.length === 0 ? folderName : null,
      filenameMap
    })
    return { added: true, error: problems.join('. ') }
  }

  /** The other files keep their output names */
  const removeFile = (file: File) => {
    const files = latest.current.files.filter(f => f !== file)
    const filenameMap = new Map(latest.current.filenameMap)
    filenameMap.delete(file)
    update(files.length > 0 ? { ...latest.current, files, filenameMap } : EMPTY)
  }

  const moveFile = (file: File, toIndex: number) => {
    const files = moveItem(latest.current.files, file, toIndex)
    if (files === latest.current.files) return
    update({ ...latest.current, files })
    addLog('info', 'Reordered files', { file: file.name, toPosition: toIndex + 1 })
  }

  const clearFiles = () => update(EMPTY)

  return { ...selection, addFiles, removeFile, moveFile, clearFiles }
}
