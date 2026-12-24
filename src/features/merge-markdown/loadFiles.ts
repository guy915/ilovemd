import { formatFileSize } from '@/lib/format'
import { MERGE_LIMITS } from './limits'
import type { MarkdownFile, Notice } from './types'

let nextId = 0

export function isMarkdownFilename(name: string): boolean {
  return /\.(md|markdown)$/i.test(name)
}

/** By name only: systems report all sorts of MIME types for Markdown */
function rejection(file: File): string | null {
  if (!isMarkdownFilename(file.name)) return 'Not a markdown file'
  if (file.size > MERGE_LIMITS.MAX_FILE_SIZE) {
    return `File too large (max ${formatFileSize(MERGE_LIMITS.MAX_FILE_SIZE)})`
  }
  return null
}

function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error(reader.error?.message ?? 'Unknown error'))
    reader.readAsText(file)
  })
}

/** What was left out before the files got here, from a folder */
export interface LeftOut {
  /** Files that are not Markdown */
  notMarkdown?: number
  /** Names of files or folders that could not be read */
  unreadable?: string[]
  subfolders?: number
}

export interface LoadOptions extends LeftOut {
  /** Images that belong to a file, from a conversion */
  images?: ReadonlyMap<File, Record<string, Blob>>
}

export function subfolderMessage(count: number): string {
  return `${count} subfolder(s) skipped. Only files directly inside a folder are added.`
}

/** Validate and read picked files, within the limits left by the current ones */
export async function loadFiles(
  selected: File[],
  current: MarkdownFile[],
  { notMarkdown = 0, unreadable = [], subfolders = 0, images }: LoadOptions = {}
): Promise<{ added: MarkdownFile[]; notice: Notice | null; readErrors: string[] }> {
  const added: MarkdownFile[] = []
  const messages: string[] = []
  const readErrors: string[] = []
  let totalSize = current.reduce((sum, f) => sum + f.file.size, 0)
  let skipped = 0

  // One at a time, so that only files really added use up the limits
  for (const file of selected) {
    const reason = rejection(file)
    if (reason) {
      messages.push(`${file.name}: ${reason}`)
    } else if (current.length + added.length >= MERGE_LIMITS.MAX_FILES) {
      skipped++
    } else if (totalSize + file.size > MERGE_LIMITS.MAX_TOTAL_SIZE) {
      messages.push(`${file.name}: Would exceed total size limit of ${formatFileSize(MERGE_LIMITS.MAX_TOTAL_SIZE)}`)
    } else {
      try {
        const content = await readText(file)
        if (content.includes('\0')) {
          messages.push(`${file.name}: Not a text file`)
          continue
        }
        added.push({ id: `file-${++nextId}`, file, content, images: images?.get(file) })
        totalSize += file.size
      } catch (error) {
        messages.push(`${file.name}: Failed to read file`)
        readErrors.push(`${file.name}: Failed to read file - ${(error as Error).message}`)
      }
    }
  }

  for (const name of unreadable) {
    messages.push(`${name}: Failed to read file`)
    readErrors.push(`${name}: Failed to read file`)
  }

  // How many files the last message is about, which matters when it is the only one
  let lastCount = 1
  if (notMarkdown > 0) {
    messages.push(`${notMarkdown} file(s) skipped because they are not Markdown.`)
    lastCount = notMarkdown
  }
  if (subfolders > 0) {
    messages.push(subfolderMessage(subfolders))
    lastCount = subfolders
  }
  if (skipped > 0) {
    messages.push(`Maximum ${MERGE_LIMITS.MAX_FILES} files allowed. ${skipped} file(s) skipped.`)
    lastCount = skipped
  }

  let notice: Notice | null = null
  if (messages.length > 0) {
    const title =
      messages.length > 1
        ? `${messages.length} problems with the selected files:`
        : lastCount === 1
          ? 'A file was not added:'
          : 'Some files were not added:'
    notice = { title, messages }
  }

  return { added, notice, readErrors }
}
