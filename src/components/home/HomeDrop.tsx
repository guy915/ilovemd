'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import ToolIcon from '@/components/common/ToolIcon'
import { flySheets } from '@/components/common/flySheets'
import { useLogs } from '@/features/diagnostics/LogContext'
import { readDroppedFiles } from '@/lib/droppedFiles'
import { filterConvertibleFiles, leaveOutFolderPictures } from '@/lib/files'
import { handOffFiles } from '@/lib/handoff'
import { isConvertibleName, isPdfName } from '@/lib/marker/fileTypes'
import { cn } from '@/lib/classNames'
import { TOOLS } from '@/lib/site'
import PaperStage from './PaperStage'

const isMarkdownName = (name: string) => /\.(md|markdown)$/i.test(name)

/**
 * The first screen: a desk with the headline (`children`), the two tools, and the page that turns
 * over. PDFs, pictures or Markdown files dropped anywhere on the home page open the right tool.
 */
export default function HomeDrop({ children }: { children?: ReactNode }) {
  const router = useRouter()
  const { addLog } = useLogs()
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')

  const open = (files: File[], at: { x: number; y: number }, fromFolder = false) => {
    if (files.length === 0 && !fromFolder) return
    const convertible = filterConvertibleFiles(files)
    const documents = fromFolder ? leaveOutFolderPictures(convertible) : convertible
    const markdown = files.filter((file) => isMarkdownName(file.name))
    // Pictures next to Markdown files are most likely the images in them
    if (documents.some((file) => isPdfName(file.name)) && markdown.length > 0) {
      setError('Add PDFs or Markdown files, not both at once. They go to different tools.')
      return
    }
    if (documents.length === 0 && markdown.length === 0) {
      setError(fromFolder ? 'There are no PDFs, pictures or Markdown files directly in that folder.' : 'Those are not PDFs, pictures or Markdown files.')
      return
    }

    setError('')
    const convert = markdown.length === 0
    addLog('info', `Home page: opening ${convert ? 'PDF to Markdown' : 'Merge Markdown'} with files`, {
      fileCount: convert ? documents.length : markdown.length,
    })
    flySheets(files.length, at)
    handOffFiles(convert ? 'pdf' : 'merge', convert ? documents : markdown)
    router.push(convert ? '/pdf-to-markdown' : '/merge-markdown')
  }

  // The listeners stay for as long as the page does, and call the latest `open`
  const openRef = useRef(open)
  useEffect(() => {
    openRef.current = open
  })

  useEffect(() => {
    // dragenter and dragleave fire for every element the pointer crosses
    let depth = 0
    const controller = new AbortController()
    const on = (type: 'dragenter' | 'dragleave' | 'dragover' | 'drop', run: (event: DragEvent) => void) =>
      document.addEventListener(
        type,
        (event) => {
          // Dragged text and links are not for this page
          if (event.dataTransfer?.types?.includes('Files') === false) return
          event.preventDefault() // Otherwise the browser opens the dropped file
          run(event)
        },
        { signal: controller.signal }
      )
    on('dragenter', () => setDragging(++depth > 0))
    on('dragleave', () => setDragging(--depth > 0))
    on('dragover', () => {})
    on('drop', (event) => {
      depth = 0
      setDragging(false)
      const at = { x: event.clientX, y: event.clientY }
      const items = event.dataTransfer?.items
      const folders = items ? readDroppedFiles(items, (name) => isConvertibleName(name) || isMarkdownName(name)) : null
      if (!folders) return openRef.current(Array.from(event.dataTransfer?.files ?? []), at)
      void folders.then(({ files }) => {
        if (!controller.signal.aborted) openRef.current(files, at, true)
      })
    })
    return () => controller.abort()
  }, [])

  return (
    <div className="desk-track">
      <section className="desk isolate overflow-clip text-desk-ink">
        <div className="mx-auto grid w-full max-w-[84rem] px-5 sm:px-8 md:min-h-[max(34rem,calc(100dvh-3.75rem))] md:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] md:items-center md:gap-6">
          {/* Above the pages, which slide far to the left when files are dragged in */}
          <div className="relative z-10 pt-8 sm:pt-12 md:py-10">
            {children}
            <ul className="mt-7 grid max-w-[36rem] gap-3 min-[400px]:grid-cols-2 sm:mt-10 sm:gap-4">
              {TOOLS.map(({ title, short, href, icon }) => (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={() => addLog('info', `Tool link clicked: ${title}`, { href, title })}
                    className={cn('tool-card sheet block h-full rounded-2xl p-4 text-ink focus-visible:outline-white sm:p-6', dragging && 'is-open')}
                  >
                    <span className="flex items-center gap-3 min-[400px]:block">
                      <ToolIcon name={icon} className="size-11 sm:size-13" />
                      <span className="block text-lg font-semibold leading-6 min-[400px]:mt-3 sm:text-xl lg:text-[1.375rem] lg:leading-7">{title}</span>
                    </span>
                    <span className="mt-1.5 block text-pretty text-sm leading-5 text-muted sm:text-base sm:leading-6">{short}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-5 pointer-coarse:hidden">
              {dragging ? <b role="status" aria-label="Drop zone active">Drop them here</b> : 'Or drop your files anywhere on this page.'}
            </p>
            <div role="alert">
              {error && <p className="mt-5 max-w-[36rem] rounded-xl bg-danger-soft px-4 py-3 font-medium text-danger">{error}</p>}
            </div>
          </div>
          <PaperStage active={dragging} className="mx-auto w-[min(100%,30rem)] max-md:mb-8 max-md:mt-8 md:w-full" />
        </div>
      </section>
    </div>
  )
}
