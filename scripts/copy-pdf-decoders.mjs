/**
 * Puts the decoders for scanned pages (JBIG2 and JPEG 2000) of pdf.js in public/, where it loads
 * them from when a PDF needs one. Runs before `dev` and `build`, so they always match its version.
 */
import { copyFileSync, mkdirSync } from 'node:fs'

const FROM = new URL('../node_modules/pdfjs-dist/wasm/', import.meta.url)
const TO = new URL('../public/pdf-decoders/', import.meta.url)

mkdirSync(TO, { recursive: true })
for (const name of ['jbig2_nowasm_fallback.js', 'openjpeg_nowasm_fallback.js']) {
  copyFileSync(new URL(name, FROM), new URL(name, TO))
}
