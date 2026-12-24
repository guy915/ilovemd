import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import {
  addConversionToZip,
  createResultsZip,
  getImageFolderName,
  hasImages,
  rewriteImageLinks,
  removeImageLinks,
  withImagePaths,
} from './conversionZip'

/** Every image link in the markdown, decoded the way a viewer resolves it */
function linkedPaths(markdown: string): string[] {
  const links = markdown.matchAll(/\]\(([^)\s]+)[^)]*\)|src="([^"]+)"/g)
  return Array.from(links, m => decodeURIComponent(m[1] ?? m[2]))
}

const blob = (text: string) => new Blob([text], { type: 'image/png' })

describe('conversionZip', () => {
  it('names the image folder after the markdown file', () => {
    expect(getImageFolderName('report.md')).toBe('report_images')
    expect(getImageFolderName('docs/My File.md')).toBe('My File_images')
  })

  it('rewrites markdown and HTML image links', () => {
    const md = '![](_page_0_Picture_1.jpeg)\n![alt](_page_0_Picture_1.jpeg "t")\n<img src="_page_1_Figure_2.png">'
    expect(rewriteImageLinks(md, ['_page_0_Picture_1.jpeg', '_page_1_Figure_2.png'], 'report_images')).toBe(
      '![](report_images/_page_0_Picture_1.jpeg)\n![alt](report_images/_page_0_Picture_1.jpeg "t")\n<img src="report_images/_page_1_Figure_2.png">'
    )
  })

  it('encodes characters that would break a link', () => {
    expect(rewriteImageLinks('![](a b.png) <img src="a%20b.png">', ['a b.png'], 'x (1) #2?%_images')).toBe(
      '![](x%20%281%29%20%232%3F%25_images/a%20b.png) <img src="x%20%281%29%20%232%3F%25_images/a%20b.png">'
    )
  })

  it('links to files that exist in the ZIP, which keeps the real names', async () => {
    const zip = new JSZip()
    const images = { 'fig (1) #2?.png': blob('a'), '100% sure.png': blob('b') }
    const markdown = '![](fig (1) #2?.png)\n![x](100%25%20sure.png "t")\n<img src="100% sure.png">'
    addConversionToZip(zip, 'out/My report (v2) #1.md', markdown, images)

    const written = await zip.file('out/My report (v2) #1.md')!.async('string')
    const paths = linkedPaths(written)
    expect(paths).toHaveLength(3)
    for (const path of paths) expect(zip.file(`out/${path}`)).not.toBeNull()
    expect(zip.file('out/My report (v2) #1_images/fig (1) #2?.png')).not.toBeNull()
  })

  it('adds markdown and images to a ZIP', async () => {
    const zip = new JSZip()
    addConversionToZip(zip, 'a.md', '![](x.png)', { 'x.png': blob('PNGDATA') })
    addConversionToZip(zip, 'b.md', '# no images')

    expect(await zip.file('a.md')!.async('string')).toBe('![](a_images/x.png)')
    expect(await zip.file('a_images/x.png')!.async('string')).toBe('PNGDATA')
    expect(await zip.file('b.md')!.async('string')).toBe('# no images')
  })

  it('keeps image names inside their folder', () => {
    const zip = new JSZip()
    addConversionToZip(zip, 'a.md', '![](../evil.png)', { '../evil.png': blob('x') })
    expect(zip.file('a_images/evil.png')).not.toBeNull()
    expect(Object.keys(zip.files).some(name => name.includes('..'))).toBe(false)
  })

  it('detects empty image sets', () => {
    expect(hasImages(undefined)).toBe(false)
    expect(hasImages({})).toBe(false)
    expect(hasImages({ a: blob('b') })).toBe(true)
  })

  it('builds a ZIP of results, with folders for the images', async () => {
    const zipped = await createResultsZip([
      { name: 'a.md', markdown: '![](x.png)', images: { 'x.png': blob('x') } },
      { name: 'docs/b.md', markdown: '# b', images: {} },
    ])
    const zip = await JSZip.loadAsync(zipped)
    expect(await zip.file('a.md')!.async('string')).toBe('![](a_images/x.png)')
    expect(await zip.file('a_images/x.png')!.async('string')).toBe('x')
    expect(await zip.file('docs/b.md')!.async('string')).toBe('# b')
  })

  it('puts the image folder into links and names for use elsewhere', () => {
    const image = blob('x')
    expect(withImagePaths({ name: 'My a.md', markdown: '![](x.png)', images: { 'x.png': image } })).toEqual({
      name: 'My a.md',
      content: '![](My%20a_images/x.png)',
      images: { 'My a_images/x.png': image },
    })
  })
})

it('removes the links of missing images, and only those', () => {
  expect(removeImageLinks('a ![x](p (1).png "t") b ![](q.png) <img src="p (1).png" alt=""> c', ['p (1).png'])).toBe('a  b ![](q.png)  c')
})
