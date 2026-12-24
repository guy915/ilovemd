/**
 * Packaging of converted markdown together with its extracted images.
 *
 * Marker writes image links that point at bare file names, for example
 * `![](_page_0_Picture_1.jpeg)`. In a download, each markdown file gets its own
 * image folder next to it (`report_images/`), and the links are rewritten to match,
 * so images from different PDFs can't overwrite each other in a batch ZIP.
 */

import type JSZip from 'jszip'

export function hasImages(images: Record<string, Blob> | undefined | null): images is Record<string, Blob> {
  return !!images && Object.keys(images).length > 0
}

/** Make an image name safe to use as a single path segment in a ZIP */
function safeImageName(name: string): string {
  const base = name.split(/[\\/]/).pop() || 'image'
  return base.replace(/^\.+/, '_') || 'image'
}

/** Image folder for a markdown file, e.g. "report.md" -> "report_images" */
export function getImageFolderName(markdownFilename: string): string {
  const base = markdownFilename.split('/').pop() || markdownFilename
  const stem = base.replace(/\.(md|markdown)$/i, '')
  return `${stem}_images`
}

/** Encode one path segment of a link. Parentheses too: they end a markdown link early. */
function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/[()]/g, char => (char === '(' ? '%28' : '%29'))
}

/**
 * Point image links in the markdown at `folder/<name>`.
 * Handles both `](name)` and `](name "title")`, and links in HTML `<img src="name">`.
 */
export function rewriteImageLinks(markdown: string, imageNames: string[], folder: string): string {
  let result = markdown
  for (const name of imageNames) {
    const target = `${encodeSegment(folder)}/${encodeSegment(safeImageName(name))}`
    for (const original of new Set([name, encodeURI(name)])) {
      result = result
        .split(`](${original})`).join(`](${target})`)
        .split(`](${original} `).join(`](${target} `)
        .split(`src="${original}"`).join(`src="${target}"`)
    }
  }
  return result
}

/** Take out the links of images that are missing, so they don't show as broken pictures */
export function removeImageLinks(markdown: string, imageNames: string[]): string {
  let result = markdown
  for (const name of imageNames) {
    const written = [name, encodeURI(name)].map(text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
    result = result
      .replace(new RegExp(`!\\[[^\\]]*\\]\\((?:${written})(?: [^)]*)?\\)`, 'g'), '')
      .replace(new RegExp(`<img\\b[^>]*\\bsrc="(?:${written})"[^>]*>`, 'g'), '')
  }
  return result
}

/**
 * Add a converted markdown file and its images to a ZIP.
 * @param markdownPath - Path of the markdown file inside the ZIP (may include folders)
 */
export function addConversionToZip(
  zip: JSZip,
  markdownPath: string,
  markdown: string,
  images?: Record<string, Blob>
): void {
  if (!hasImages(images)) {
    zip.file(markdownPath, markdown)
    return
  }

  const slash = markdownPath.lastIndexOf('/')
  const dir = slash >= 0 ? markdownPath.slice(0, slash + 1) : ''
  const folder = getImageFolderName(markdownPath)

  zip.file(markdownPath, rewriteImageLinks(markdown, Object.keys(images), folder))
  for (const [name, data] of Object.entries(images)) {
    // Images are compressed already
    zip.file(`${dir}${folder}/${safeImageName(name)}`, data, { compression: 'STORE' })
  }
}

async function buildZip(fill: (zip: JSZip) => void): Promise<Blob> {
  // Loaded on demand (client only); the fallback covers the CommonJS module shape
  const jszip = await import('jszip')
  const zip = new (jszip.default || jszip)()
  fill(zip)
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}

/** ZIP with converted files. `name` is the markdown file's path in the ZIP and must be unique. */
export function createResultsZip(
  results: { name: string; markdown: string; images: Record<string, Blob> }[]
): Promise<Blob> {
  return buildZip(zip => {
    for (const { name, markdown, images } of results) addConversionToZip(zip, name, markdown, images)
  })
}

/** The same as in a ZIP, for use elsewhere: links and image names include the image folder */
export function withImagePaths(
  { name, markdown, images }: { name: string; markdown: string; images: Record<string, Blob> }
): { name: string; content: string; images: Record<string, Blob> } {
  const folder = getImageFolderName(name)
  return {
    name,
    content: rewriteImageLinks(markdown, Object.keys(images), folder),
    images: Object.fromEntries(
      Object.entries(images).map(([image, data]) => [`${folder}/${safeImageName(image)}`, data])
    ),
  }
}
