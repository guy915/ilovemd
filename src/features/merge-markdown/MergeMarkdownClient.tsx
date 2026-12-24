'use client'

import { useRef, useState } from 'react'
import { FolderIcon, SortIcon } from '@/components/common/icons'
import DropVeil from '@/components/tool/DropVeil'
import { TILE_LIST } from '@/components/tool/FileTile'
import RoundButton from '@/components/tool/RoundButton'
import ToolStart, { takePicked } from '@/components/tool/ToolStart'
import Workspace, { AddButton } from '@/components/tool/Workspace'
import { useReorderDrag } from '@/components/tool/useReorderDrag'
import { bindSheets, useSheetMotion } from '@/components/tool/useSheetMotion'
import { useLogs } from '@/features/diagnostics/LogContext'
import { filterImmediateFolderFiles } from '@/lib/files'
import { FileCard } from './components/FileCard'
import { MergeResult } from './components/MergeResult'
import { MergeSettings } from './components/MergeSettings'
import { NoticeBox } from './components/NoticeBox'
import { UndoBar } from './components/UndoBar'
import { PreviewDialog } from './components/PreviewDialog'
import { useFileDropZone } from './hooks/useFileDropZone'
import { useMergeDownload } from './hooks/useMergeDownload'
import { useMergeFiles } from './hooks/useMergeFiles'
import { MERGE_LIMITS } from './limits'
import { isMarkdownFilename, subfolderMessage } from './loadFiles'
import type { MarkdownFile, MergeOptions } from './types'

/** What a picked folder holds besides its own Markdown files, hidden entries aside */
function leftOutOfFolder(picked: File[]) {
  const paths = picked.map((file) => (file.webkitRelativePath || file.name).split('/'))
  const notMarkdown = filterImmediateFolderFiles(picked)
    .filter((file) => !isMarkdownFilename(file.name) && !file.name.startsWith('.')).length
  const subfolders = new Set(paths.filter((p) => p.length > 2 && !p[1].startsWith('.')).map((p) => p[1])).size
  return { notMarkdown, subfolders }
}

const TITLE = 'Merge Markdown'

export default function MergeMarkdownClient() {
  const { addLog } = useLogs()
  const [options, setOptions] = useState<MergeOptions>({ separator: 'newline', addHeaders: true })
  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)

  const { files, sortMode, lastRemoved, notice, setNotice, addFiles, removeFile, reorderFile, toggleSort, undo, forgetRemoved, clearAll } = useMergeFiles()
  const { orderedItems: orderedFiles, draggedItem, dragProps } = useReorderDrag(files, reorderFile)
  const { isDragging, dropZoneProps } = useFileDropZone({ addFiles, setNotice })
  const { mergeAndDownload, savedText } = useMergeDownload(files, options, setNotice)

  const listRef = useRef<HTMLOListElement>(null)
  useSheetMotion(listRef, orderedFiles, draggedItem)

  /** Shows the result in place of the files */
  const [merged, setMerged] = useState(false)
  const merge = async () => {
    // First: the save dialog only opens straight from the click
    const saving = mergeAndDownload()
    const bound = bindSheets(listRef.current)
    if (!(await saving)) return
    await bound
    setMerged(true)
    window.scrollTo({ top: 0 })
  }

  const [preview, setPreview] = useState<MarkdownFile | null>(null)

  const [announcement, setAnnouncement] = useState('')
  const moveAndAnnounce = (file: MarkdownFile, toIndex: number) => {
    reorderFile(file, toIndex)
    setAnnouncement(`${file.file.name} is now ${toIndex + 1} of ${files.length}`)
  }

  const openPicker = (input: HTMLInputElement | null, log: string) => {
    addLog('info', log)
    input?.click()
  }

  const handleFilesPicked = (picked: File[]) => {
    if (picked.length > 0) void addFiles(picked)
    else addLog('info', 'File selection cancelled')
  }

  const handleFolderPicked = (picked: File[]) => {
    if (picked.length === 0) {
      addLog('info', 'Folder selection cancelled')
      return
    }

    const markdown = filterImmediateFolderFiles(picked).filter((file) => isMarkdownFilename(file.name))
    const leftOut = leftOutOfFolder(picked)
    if (markdown.length === 0) {
      addLog('error', 'No markdown files found in the immediate folder')
      setNotice({
        title: 'No files were added:',
        messages: [
          'No Markdown (.md or .markdown) files found in the selected folder',
          ...(leftOut.subfolders > 0 ? [subfolderMessage(leftOut.subfolders)] : []),
        ],
      })
      return
    }
    addLog('info', `Found ${markdown.length} markdown file(s) in folder`)
    void addFiles(markdown, leftOut)
  }

  const notices = (
    <>
      <DropVeil show={isDragging && files.length > 0} />
      <div role="alert">{notice && <NoticeBox notice={notice} onDismiss={() => setNotice(null)} />}</div>
      {lastRemoved && <UndoBar key={files.length} count={lastRemoved.count} onUndo={undo} onDismiss={forgetRemoved} />}
    </>
  )

  if (files.length === 0) {
    return (
      <div className="flex flex-1 flex-col" {...dropZoneProps}>
        {notices}
        <ToolStart
          title={TITLE}
          subtitle="Many files into one. They never leave your browser."
          pick="Select Markdown files"
          from="markdown"
          active={isDragging}
          accept=".md,.markdown"
          onFiles={handleFilesPicked}
          onFolder={handleFolderPicked}
        >
          <span className="pointer-coarse:hidden">or drop files and folders here. </span>
          Up to {MERGE_LIMITS.MAX_FILES} files.
        </ToolStart>
      </div>
    )
  }

  if (merged) {
    return (
      <div
        className="flex flex-1 flex-col"
        {...dropZoneProps}
        onDrop={(event) => {
          // New files are added to the others, so those are shown again
          setMerged(false)
          void dropZoneProps.onDrop(event)
        }}
      >
        {notices}
        <MergeResult
          fileCount={files.length}
          savedText={savedText}
          onDownload={() => void mergeAndDownload()}
          onBack={() => setMerged(false)}
        />
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col" {...dropZoneProps}>
      <input ref={fileInputRef} type="file" accept=".md,.markdown" multiple hidden onChange={(e) => handleFilesPicked(takePicked(e))} />
      <input ref={folderInputRef} type="file" webkitdirectory="" hidden onChange={(e) => handleFolderPicked(takePicked(e))} />
      {notices}

      <Workspace
        title={TITLE}
        tools={
          <>
            <AddButton count={files.length} label="Add files" onClick={() => openPicker(fileInputRef.current, 'Add files button clicked')} />
            <RoundButton
              label="Add a folder"
              icon={<FolderIcon className="size-4.5" />}
              look="desk"
              side="left"
              onClick={() => openPicker(folderInputRef.current, 'Add a folder button clicked')}
            />
            <RoundButton
              label={sortMode === 'alphabetical' ? 'Sort Z to A' : 'Sort A to Z'}
              icon={<SortIcon />}
              look="plain"
              side="left"
              disabled={files.length < 2}
              onClick={toggleSort}
            />
          </>
        }
        options={
          <MergeSettings
            fileCount={files.length}
            totalSize={files.reduce((sum, { file }) => sum + file.size, 0)}
            options={options}
            onOptionsChange={setOptions}
            onClearAll={clearAll}
          />
        }
        action="Merge Markdown"
        onAction={() => void merge()}
        note={savedText}
      >
        <ol ref={listRef} aria-label="Files to merge" className={TILE_LIST}>
          {orderedFiles.map((markdownFile, index) => (
            <FileCard
              key={markdownFile.id}
              markdownFile={markdownFile}
              isDragged={draggedItem === markdownFile}
              position={index + 1}
              total={orderedFiles.length}
              onOpen={setPreview}
              onRemove={removeFile}
              onMove={moveAndAnnounce}
              {...dragProps(markdownFile)}
            />
          ))}
        </ol>
      </Workspace>

      <p className="sr-only" role="status">{announcement}</p>
      {preview && <PreviewDialog file={preview} onClose={() => setPreview(null)} />}
    </div>
  )
}
