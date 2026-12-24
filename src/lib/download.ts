const REVOKE_DELAY_MS = 60_000

/**
 * Triggers a file download in the browser
 * @param content - The file content (string or Blob)
 * @param filename - The filename to save as
 * @param mimeType - The MIME type of the file (default: 'text/markdown')
 * @throws Error if Blob creation, URL creation, or DOM operations fail.
 *         Does NOT throw if the download is cancelled by the user or blocked by browser restrictions (e.g., popup blockers).
 *         All errors include the filename in the error message for better debugging.
 */
export function downloadFile(content: string | Blob, filename: string, mimeType: string = 'text/markdown'): void {
  let url = ''
  let link: HTMLAnchorElement | undefined

  try {
    // An empty string is a valid (empty) file
    if (content === null || content === undefined) {
      throw new Error('Cannot download empty content')
    }
    if (!filename || filename.trim().length === 0) {
      throw new Error('Invalid filename provided')
    }

    const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType })
    url = URL.createObjectURL(blob)

    link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()

    // Revoking at once can cancel the download in some browsers
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS)
  } catch (error) {
    if (url) URL.revokeObjectURL(url)
    const err = error instanceof Error ? error : new Error('Unknown download error')
    throw new Error(`Failed to download file "${filename}": ${err.message}`, { cause: err })
  } finally {
    link?.remove()
  }
}

/** A save that failed for a reason the user can act on */
export class SaveError extends Error {
  constructor(readonly reason: 'disk-full' | 'out-of-memory', options?: ErrorOptions) {
    super(reason === 'disk-full' ? 'Insufficient disk space' : 'File too large for browser memory', options)
    this.name = 'SaveError'
  }
}

interface SaveFilePickerWindow {
  showSaveFilePicker?: (options: {
    suggestedName: string
    types: { description: string; accept: Record<string, string[]> }[]
  }) => Promise<{
    createWritable: () => Promise<{
      write: (data: string | Blob) => Promise<void>
      close: () => Promise<void>
      abort?: () => Promise<void>
    }>
  }>
}

function toSaveError(error: unknown): unknown {
  if (error instanceof Error || error instanceof DOMException) {
    if (error.name === 'QuotaExceededError' || /quota/i.test(error.message)) {
      return new SaveError('disk-full', { cause: error })
    }
    if (/memory|allocation/i.test(error.message)) return new SaveError('out-of-memory', { cause: error })
  }
  return error
}

/**
 * Save a file with the browser's save dialog (Chrome, Edge), or as a normal download elsewhere.
 * @param content - The content, or a function that builds it. A function runs after the dialog,
 *                  because the dialog only opens shortly after a click.
 * @returns 'saved' when written through the dialog, 'downloaded' when handed to the browser's
 *          downloads, or 'cancelled' when the user closed the dialog
 * @throws SaveError when the disk is full or the browser is out of memory; other errors as they are
 */
export async function saveFile(
  content: string | Blob | (() => Promise<Blob>),
  { filename, mimeType, description }: { filename: string; mimeType: string; description: string }
): Promise<'saved' | 'downloaded' | 'cancelled'> {
  const build = async () => (typeof content === 'function' ? content() : content)

  let writable
  const picker = (window as SaveFilePickerWindow).showSaveFilePicker
  if (picker) {
    try {
      const extension = filename.slice(filename.lastIndexOf('.'))
      const handle = await picker.call(window, {
        suggestedName: filename,
        types: [{ description, accept: { [mimeType]: [extension] } }],
      })
      writable = await handle.createWritable()
    } catch (error) {
      if ((error as Error | undefined)?.name === 'AbortError') return 'cancelled'
      // The dialog is blocked or broken and nothing is written yet: download instead
      console.error('Save dialog failed, downloading instead:', error)
    }
  }

  try {
    if (!writable) {
      downloadFile(await build(), filename, mimeType)
      return 'downloaded'
    }
    try {
      await writable.write(await build())
      await writable.close()
    } catch (error) {
      // abort() discards what was written; close() would put it in place of the old file
      await (writable.abort ? writable.abort() : writable.close()).catch(() => {})
      throw error
    }
    return 'saved'
  } catch (error) {
    if ((error as Error | undefined)?.name === 'AbortError') return 'cancelled'
    throw toSaveError(error)
  }
}
