/**
 * Helpers for picked files: which ones to take, and what to call the output
 */

import { isConvertibleName, isPictureName, stripConvertibleExtension } from '@/lib/marker/fileTypes'

type PickedFile = File & { webkitRelativePath?: string }

/** Keep only PDFs and pictures. By extension only: the server rejects other names, and accepts a missing type */
export function filterConvertibleFiles(files: File[]): File[] {
  return files.filter(file => isConvertibleName(file.name))
}

/**
 * Pictures next to PDFs in a folder mostly belong to them (covers, or the images of an earlier
 * conversion), so only a folder without PDFs is taken as pictures to convert.
 */
export function leaveOutFolderPictures(files: File[]): File[] {
  const pdfs = files.filter(file => !isPictureName(file.name))
  return pdfs.length > 0 ? pdfs : files
}

/** The same file picked again, as far as can be told without reading it */
export function isSamePick(a: File, b: File): boolean {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified &&
    ((a as PickedFile).webkitRelativePath || '') === ((b as PickedFile).webkitRelativePath || '')
}

/**
 * Keep only files directly inside the picked folder ("folder/file.pdf"), not in subfolders.
 * Files that were not picked through a folder have no relative path and are kept.
 */
export function filterImmediateFolderFiles(files: File[]): File[] {
  return files.filter(file => {
    const path = (file as PickedFile).webkitRelativePath
    return !path || path.split('/').length === 2
  })
}

/** Name of the folder a file was picked from, or null for a file picked on its own */
export function getFolderName(file: File): string | null {
  const path = (file as PickedFile).webkitRelativePath
  if (!path) return null
  const parts = path.split('/')
  return parts.length > 1 ? parts[0] : null
}

// File systems allow 255 bytes; this leaves room for what is added later, such as "_images"
const MAX_NAME_BYTES = 200
const utf8Length = (text: string) => new TextEncoder().encode(text).length

/** A name from a stem and an ending such as " (1).md", usable on Windows, macOS and Linux */
function buildName(stem: string, ending: string): string {
  const trim = (text: string) => text.replace(/[. ]+$/, '')
  let safe = trim(stem.replace(/[<>:"|?*\\/\u0000-\u001f\u007f]/g, '_'))
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9]) *(\.|$)/i.test(safe)) safe = `_${safe}`

  let room = MAX_NAME_BYTES - utf8Length(ending)
  let cut = ''
  // By code point, so that a surrogate pair is never split
  for (const char of safe) {
    room -= utf8Length(char)
    if (room < 0) break
    cut += char
  }
  return `${trim(cut) || 'document'}${ending}`
}

/** Make one file name safe to save or to put in a ZIP, keeping its extension */
export function safeFileName(name: string): string {
  const trimmed = name.replace(/[. ]+$/, '')
  // A very long "extension" is just part of the name
  const extension = /(?<=.)\.[^.<>:"|?*\\/\s]{1,16}$/.exec(trimmed)?.[0] ?? ''
  return buildName(trimmed.slice(0, trimmed.length - extension.length), extension)
}

/** macOS and Windows ignore case, and macOS ignores the Unicode form, when unpacking a ZIP */
const nameKey = (name: string) => name.normalize('NFC').toUpperCase().toLowerCase()

/**
 * Give each PDF or picture its own markdown file name, adding a number when a name is taken:
 * "report.pdf" -> "report.md", and a second "Report.pdf" -> "Report (1).md".
 * Distinct stems also keep the image folders ("<stem>_images") apart.
 * @param existing - Names already given to earlier files; returned as part of the new map
 */
export function assignMarkdownNames(files: File[], existing: ReadonlyMap<File, string> = new Map()): Map<File, string> {
  const names = new Map(existing)
  const taken = new Set([...names.values()].map(nameKey))
  for (const file of files) {
    const stem = stripConvertibleExtension(file.name)
    let name = buildName(stem, '.md')
    for (let n = 1; taken.has(nameKey(name)); n++) name = buildName(stem, ` (${n}).md`)
    names.set(file, name)
    taken.add(nameKey(name))
  }
  return names
}

/**
 * Replace a file name's extension (without the dot), or add one if it has none.
 * @example
 * replaceExtension('document.pdf', 'md') // 'document.md'
 * replaceExtension('file.tar.gz', 'md') // 'file.tar.md'
 * replaceExtension('.config', 'md') // '.config.md'
 */
export function replaceExtension(filename: string, newExtension: string): string {
  const dot = filename.lastIndexOf('.')
  // No dot, or only dots before the last one (".config", "..config"): there is no extension to replace
  const hasExtension = dot > 0 && !/^\.+$/.test(filename.slice(0, dot))
  return `${hasExtension ? filename.slice(0, dot) : filename}.${newExtension}`
}
