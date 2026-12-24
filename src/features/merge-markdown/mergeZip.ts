/**
 * The ZIP for a merge with images: merged.md plus every image at the path its link names.
 */
import type { MarkdownFile } from './types'

const MARKDOWN_NAME = 'merged.md'

export function hasImages(files: MarkdownFile[]): boolean {
  return files.some(({ images }) => images && Object.keys(images).length > 0)
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** The path inside the ZIP that a link points at, without anything that could leave the ZIP */
function zipPath(link: string): string {
  const segments = link.split(/[\\/]/).map(decodeSegment).join('/').split('/')
  return segments.filter((s) => s !== '' && s !== '.' && s !== '..').join('/') || 'image'
}

/** Parentheses too: they end a markdown link early */
function encodePath(path: string): string {
  return path
    .split('/')
    .map((s) => encodeURIComponent(s).replace(/\(/g, '%28').replace(/\)/g, '%29'))
    .join('/')
}

/** Rewrite image destinations in markdown links, reference definitions and HTML src */
function rewriteLinks(content: string, targets: Map<string, string>): string {
  if (targets.size === 0) return content
  const names = [...targets.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const pattern = new RegExp(`(\\]\\(<?|\\]:[ \\t]*<?|\\bsrc=["'])(?:\\./)?(${names.join('|')})(?=[)>"'\\s]|$)`, 'gm')
  return content.replace(pattern, (_, before: string, name: string) => before + targets.get(name))
}

/** Differences in case or Unicode form would overwrite each other on some systems */
const sameFileKey = (path: string) => path.normalize('NFC').toLowerCase()

/**
 * Choose a place in the ZIP for every image. A file whose image path is already taken
 * gets that folder renamed, and its links rewritten.
 */
export function placeImages(files: MarkdownFile[]): { files: MarkdownFile[]; images: [string, Blob][] } {
  const taken = new Set([MARKDOWN_NAME])
  const images: [string, Blob][] = []

  const placed = files.map((file) => {
    const folders = new Map<string, { link: string; path: string; name: string; blob: Blob }[]>()
    for (const [link, blob] of Object.entries(file.images ?? {})) {
      const path = zipPath(link)
      const slash = path.lastIndexOf('/')
      const folder = path.slice(0, Math.max(slash, 0))
      const group = folders.get(folder) ?? []
      group.push({ link, path, name: path.slice(slash + 1), blob })
      folders.set(folder, group)
    }

    const targets = new Map<string, string>()
    for (const [folder, group] of folders) {
      const inside = (dir: string, name: string) => (dir ? `${dir}/${name}` : name)
      let dir = folder
      for (let n = 2; group.some(({ name }) => taken.has(sameFileKey(inside(dir, name)))); n++) {
        dir = `${folder || 'images'}_${n}`
      }
      for (const { link, path, name, blob } of group) {
        let target = inside(dir, name)
        // Two names in one file that differ only in case
        for (let n = 2; taken.has(sameFileKey(target)); n++) {
          target = inside(dir, name.replace(/(\.[^.]*)?$/, `_${n}$1`))
        }
        taken.add(sameFileKey(target))
        images.push([target, blob])
        if (target === path && path === link) continue
        if (target === path && encodePath(path) === link) continue
        for (const written of [link, encodeURI(link), encodePath(link), path, encodeURI(path), encodePath(path)]) {
          targets.set(written, encodePath(target))
        }
      }
    }
    return { ...file, content: rewriteLinks(file.content, targets) }
  })

  return { files: placed, images }
}

export async function buildMergeZip(markdown: string, images: [string, Blob][]): Promise<Blob> {
  // Loaded on demand (client only); the fallback covers the CommonJS module shape
  const jszip = await import('jszip')
  const zip = new (jszip.default || jszip)()
  zip.file(MARKDOWN_NAME, markdown)
  // Images are already compressed, so compressing them again only costs time
  for (const [path, blob] of images) zip.file(path, blob, { compression: 'STORE' })
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}
