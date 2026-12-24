import { getDocument, PDFDataRangeTransport, PDFWorker } from 'pdfjs-dist/legacy/build/pdf.mjs'

/** Read in parts: only the parts that the first page needs are loaded into memory */
const CHUNK = 256 * 1024

class FileTransport extends PDFDataRangeTransport {
  constructor(private file: File, start: Uint8Array) {
    super(file.size, start)
  }

  override requestDataRange(begin: number, end: number) {
    this.file.slice(begin, end).arrayBuffer().then(
      (part) => this.onDataRange(begin, new Uint8Array(part)),
      () => this.abort()
    )
  }
}

/** One for all files. A worker that a document makes for itself stops with it, also when another file still uses it. */
let worker: PDFWorker | undefined

/** Draws the first page of a PDF. Throws for a file that can't be read, or that has a password. */
export async function drawFirstPage(file: File, width: number): Promise<{ picture: Blob; pages: number; ratio: number }> {
  if (!worker) {
    const port = new Worker(new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' })
    worker = new PDFWorker({ port: port as unknown as null, verbosity: 0 }) // Its type is wrong in the library
  }
  const start = new Uint8Array(await file.slice(0, CHUNK).arrayBuffer())
  const task = getDocument({
    worker,
    ...(file.size > CHUNK ? { range: new FileTransport(file, start), rangeChunkSize: CHUNK } : { data: start }),
    disableAutoFetch: true,
    disableStream: true,
    verbosity: 0, // A damaged file is no error of the site
    // The security policy of the site allows no WebAssembly. These decoders for scans are plain
    // scripts, put there by scripts/copy-pdf-decoders.mjs.
    useWasm: false,
    wasmUrl: '/pdf-decoders/',
  })
  try {
    const document = await task.promise
    const page = await document.getPage(1)
    const size = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: width / Math.max(size.width, size.height * 0.77) })
    const canvas = window.document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    await page.render({ canvas, viewport }).promise
    const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85))
    if (!picture) throw new Error('The page could not be drawn')
    return { picture, pages: document.numPages, ratio: size.width / size.height }
  } finally {
    void task.destroy()
  }
}
