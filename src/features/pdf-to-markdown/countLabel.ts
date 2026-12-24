import { isPdfName } from '@/lib/marker/fileTypes'

/** "3 PDFs", or "3 files" when there are pictures among them */
export function countLabel(files: readonly { name: string }[]): string {
  const noun = files.every(({ name }) => isPdfName(name)) ? 'PDF' : 'file'
  return `${files.length} ${noun}${files.length === 1 ? '' : 's'}`
}
