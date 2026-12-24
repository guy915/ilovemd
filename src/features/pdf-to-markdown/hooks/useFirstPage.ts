import { useEffect, useState, type RefObject } from 'react'
import { isPictureName } from '@/lib/marker/fileTypes'

/** Twice the size on the screen, for sharp screens */
const WIDTH = 288
const MAX_AT_ONCE = 2

let running = 0
const waiting: (() => void)[] = []

/** At most two at a time, or a large folder would keep the computer busy */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve))
  else running++
  try {
    return await work()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

interface Drawn {
  picture: Blob
  /** Unknown for a picture */
  pages?: number
  /** Width divided by height */
  ratio: number
}

export interface FirstPage extends Omit<Drawn, 'picture'> {
  url: string
}

/** Kept with the file, so that its page is there at once when the file moves to another list */
const drawn = new WeakMap<File, Drawn>()

async function measurePicture(file: File): Promise<Drawn> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return { picture: file, ratio: image.naturalWidth / image.naturalHeight }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A picture of the first page of a file, made when `element` comes on the screen. Null until then, or if it can't be made. */
export function useFirstPage(file: File | undefined, element: RefObject<HTMLElement | null>): FirstPage | null {
  const [page, setPage] = useState<FirstPage | null>(null)

  useEffect(() => {
    if (!file || !element.current || typeof IntersectionObserver === 'undefined') return
    let gone = false
    let url: string | undefined
    const show = ({ picture, pages, ratio }: Drawn) => {
      if (gone) return
      url = URL.createObjectURL(picture)
      setPage({ url, pages, ratio })
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const known = drawn.get(file)
      if (known) return show(known)
      inTurn(async () => {
        if (gone) return
        const result = isPictureName(file.name)
          ? await measurePicture(file)
          : await (await import('../firstPage')).drawFirstPage(file, WIDTH)
        drawn.set(file, result)
        show(result)
      }).catch(() => {}) // The blank page stays. The converter says what is wrong with the file.
    }, { rootMargin: '200px' })
    observer.observe(element.current)

    return () => {
      gone = true
      observer.disconnect()
      if (url) URL.revokeObjectURL(url)
    }
  }, [file, element])

  return page
}
