'use client'

import { useId, useRef, type ChangeEvent, type ReactNode } from 'react'
import { FolderIcon } from '@/components/common/icons'
import LoosePages from './LoosePages'
import PaperStack from './PaperStack'
import RoundButton from './RoundButton'

interface ToolStartProps {
  title: string
  subtitle: string
  /** The text of the big button, such as "Select PDF files" */
  pick: string
  /** What can be dropped, how much, and what happens with it */
  children: ReactNode
  /** What the tool takes, for the pages that lie on the desk */
  from: 'pdf' | 'markdown'
  /** Files are being dragged over the page */
  active: boolean
  /** Value for the file input's accept attribute */
  accept: string
  onFiles: (files: File[]) => void
  onFolder: (files: File[]) => void
}

/** Take the picked files and reset the input, so the same files can be picked again */
export function takePicked(event: ChangeEvent<HTMLInputElement>): File[] {
  const files = Array.from(event.target.files ?? [])
  event.target.value = ''
  return files
}

/** How every tool starts: its name, and a sheet of paper on the desk with one big button */
export default function ToolStart({ title, subtitle, pick, children, from, active, accept, onFiles, onFolder }: ToolStartProps) {
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const hintId = useId()

  return (
    <div className="desk relative isolate flex flex-1 flex-col items-center overflow-clip px-5 pb-16 pt-9 text-center text-desk-ink max-lg:min-h-[52rem] md:pt-14">
      <span aria-hidden="true" className="desk-light" />
      <h1 className="text-[2rem] leading-tight md:text-[3.25rem]">{title}</h1>
      <p className="mt-2 max-w-200 text-pretty text-lg leading-6 md:text-[1.375rem] md:leading-8">{subtitle}</p>

      <PaperStack
        active={active}
        behind={<LoosePages from={from} />}
        className="mt-8 w-full max-w-160 md:mt-12"
        sheetClassName="flex flex-col items-center px-5 pb-9 pt-14 sm:px-10 sm:pb-16 sm:pt-20"
      >
        <div className="relative w-full sm:w-auto">
          <button
            type="button"
            aria-describedby={hintId}
            onClick={() => fileInput.current?.click()}
            className="min-h-20 w-full rounded-xl bg-accent px-6 sm:px-12 text-[1.375rem] font-medium text-white shadow-button transition-[background-color,scale] duration-100 hover:bg-accent-hover active:scale-[0.98] sm:min-w-82.5 sm:text-2xl"
          >
            {pick}
          </button>
          <RoundButton
            label="Select a folder"
            icon={<FolderIcon className="size-4.5" />}
            onClick={() => folderInput.current?.click()}
            className="mt-3 sm:absolute sm:left-full sm:top-1/2 sm:ml-3 sm:mt-0 sm:-translate-y-1/2"
          />
        </div>
        <p id={hintId} className="mt-4 max-w-[46ch] text-pretty leading-6 text-muted">{children}</p>
      </PaperStack>

      <input ref={fileInput} type="file" accept={accept} multiple hidden data-testid="file-input" onChange={(event) => onFiles(takePicked(event))} />
      <input ref={folderInput} type="file" webkitdirectory="" hidden data-testid="folder-input" onChange={(event) => onFolder(takePicked(event))} />
    </div>
  )
}
