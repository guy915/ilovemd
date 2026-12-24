/** A plain loop: Uint8Array.from with a function is several times slower, and results can hold many megabytes */
function decodeBase64(data: string): Uint8Array<ArrayBuffer> {
  const text = atob(data)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}

/** Decode the images of a result. A broken image is left out, so it can't cost the whole document. */
export function decodeImages(images: Record<string, string> = {}): { images: Record<string, Blob>; broken: string[] } {
  const decoded: Record<string, Blob> = {}
  const broken: string[] = []
  for (const [name, data] of Object.entries(images)) {
    try {
      const bytes = decodeBase64(data)
      decoded[name] = new Blob([bytes], { type: /\.png$/i.test(name) ? 'image/png' : 'image/jpeg' })
    } catch {
      broken.push(name)
    }
  }
  return { images: decoded, broken }
}
