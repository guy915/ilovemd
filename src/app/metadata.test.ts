import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { metadata as home } from './page'
import { metadata as about } from './about/page'
import { metadata as help } from './help/page'
import { metadata as merge } from './merge-markdown/page'
import { metadata as pdf } from './pdf-to-markdown/page'
import sitemap from './sitemap'
import { BASE_URL } from '@/lib/site'

const PAGES = {
  '/': home,
  '/pdf-to-markdown': pdf,
  '/merge-markdown': merge,
  '/help': help,
  '/about': about,
}

describe('page metadata', () => {
  it.each(Object.entries(PAGES))('%s has its own address, preview and a description that fits', (path, metadata) => {
    expect(metadata.alternates?.canonical).toBe(path)
    expect(metadata.openGraph).toMatchObject({ url: path, images: ['/opengraph-image'] })
    expect(metadata.twitter?.title).toBe(metadata.openGraph?.title)
    // Search engines cut longer ones
    expect(metadata.description!.length).toBeLessThanOrEqual(160)
  })

  it('lists exactly these pages in the sitemap', () => {
    const urls = Object.keys(PAGES).map((path) => (path === '/' ? BASE_URL : BASE_URL + path))
    expect(sitemap().map(({ url }) => url)).toEqual(urls)
    Object.keys(PAGES).forEach((path) => expect(existsSync(join('src/app', path, 'page.tsx'))).toBe(true))
  })
})
