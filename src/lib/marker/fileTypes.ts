/** The files the converter takes: PDFs, and pictures of documents. Both services take the same ones. */

const PICTURE_NAME = /\.(png|jpe?g|webp)$/i

/** For file inputs. With image/jpeg in it, iPhones hand over their HEIC photos as JPEG. */
export const CONVERTIBLE_ACCEPT = '.pdf,application/pdf,.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp'

export const isPdfName = (name: string) => name.toLowerCase().endsWith('.pdf')
export const isPictureName = (name: string) => PICTURE_NAME.test(name)
export const isConvertibleName = (name: string) => isPdfName(name) || isPictureName(name)

/** The name without the ending of a file type we convert: "scan.jpg" -> "scan" */
export const stripConvertibleExtension = (name: string) => name.replace(/\.pdf$/i, '').replace(PICTURE_NAME, '')

/** How far into the file PDF readers look for the header */
const HEADER_WINDOW = 1024

/**
 * The type of a file by its first bytes, or null if it is not what its name says. A picture may
 * have the name of another picture type, which is common for files saved from websites.
 */
export async function readFileType(file: File): Promise<string | null> {
  const header = new TextDecoder('latin1').decode(await file.slice(0, HEADER_WINDOW).arrayBuffer())
  if (!isPictureName(file.name)) return header.includes('%PDF-') ? 'application/pdf' : null
  if (header.startsWith('\u2030PNG\r\n')) return 'image/png'
  if (header.startsWith('\u00ff\u00d8\u00ff')) return 'image/jpeg'
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** The type by name only, for when the server doesn't see the file itself */
export function typeOfName(name: string): string {
  if (/\.png$/i.test(name)) return 'image/png'
  if (/\.webp$/i.test(name)) return 'image/webp'
  return isPictureName(name) ? 'image/jpeg' : 'application/pdf'
}
