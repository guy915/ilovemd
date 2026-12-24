import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { buildMergeZip, hasImages, placeImages } from './mergeZip'
import type { MarkdownFile } from './types'

const png = (body: string) => new Blob([body], { type: 'image/png' })
const entry = (content: string, images?: Record<string, Blob>): MarkdownFile => ({
  id: content,
  file: new File([content], 'a.md'),
  content,
  images,
})
const place = (...files: MarkdownFile[]) => {
  const result = placeImages(files)
  return { paths: result.images.map(([path]) => path), contents: result.files.map((f) => f.content) }
}

it('knows whether there are images', () => {
  expect(hasImages([entry('x'), entry('y', {})])).toBe(false)
  expect(hasImages([entry('x', { 'a.png': png('a') })])).toBe(true)
})

describe('placeImages', () => {
  it('leaves links alone when nothing collides', () => {
    const content = '![](a_images/x.png) ![](my%20images/y%20%281%29.png)'
    expect(place(entry(content, { 'a_images/x.png': png('a'), 'my%20images/y%20%281%29.png': png('b') }))).toEqual({
      paths: ['a_images/x.png', 'my images/y (1).png'],
      contents: [content],
    })
  })

  it('renames the later folder, ignoring case, and rewrites its links', () => {
    const later = '![](Report_Images/X.png "t") <img src="Report_Images/y.png"> [r]: Report_Images/X.png'
    const result = place(
      entry('![](report_images/x.png)', { 'report_images/x.png': png('1') }),
      entry(later, { 'Report_Images/X.png': png('2'), 'Report_Images/y.png': png('3') })
    )

    expect(result.paths).toEqual(['report_images/x.png', 'Report_Images_2/X.png', 'Report_Images_2/y.png'])
    expect(result.contents).toEqual([
      '![](report_images/x.png)',
      '![](Report_Images_2/X.png "t") <img src="Report_Images_2/y.png"> [r]: Report_Images_2/X.png',
    ])
  })

  it('skips folder names that are taken and keeps encoded links encoded', () => {
    const file = (link: string) => entry(`![](${link})`, { [link]: png(link) })
    const result = place(file('r%20x/p.png'), file('r%20x_2/p.png'), file('r%20x/p.png'))

    expect(result.paths).toEqual(['r x/p.png', 'r x_2/p.png', 'r x_3/p.png'])
    expect(result.contents[2]).toBe('![](r%20x_3/p.png)')
  })

  it('moves a bare image name into a folder on collision', () => {
    const file = () => entry('![](p.png) p.png', { 'p.png': png('p') })
    const result = place(file(), file())

    expect(result.paths).toEqual(['p.png', 'images_2/p.png'])
    expect(result.contents[1]).toBe('![](images_2/p.png) p.png')
  })

  it('separates names in one file that differ only in case', () => {
    const result = place(entry('![](i/A.png) ![](i/a.png)', { 'i/A.png': png('1'), 'i/a.png': png('2') }))
    expect(result.paths).toEqual(['i/A.png', 'i/a_2.png'])
    expect(result.contents).toEqual(['![](i/A.png) ![](i/a_2.png)'])
  })

  it('keeps paths inside the ZIP and merged.md free', () => {
    const result = place(entry('![](../x.png) ![](merged.md)', { '../x.png': png('1'), 'merged.md': png('2') }))
    expect(result.paths).toEqual(['images_2/x.png', 'images_2/merged.md'])
    expect(result.contents).toEqual(['![](images_2/x.png) ![](images_2/merged.md)'])
  })
})

it('zips the markdown with the images, storing those as they are', async () => {
  const blob = await buildMergeZip('text '.repeat(100), [['i/x.png', png('y'.repeat(500))]])
  const bytes = await new Promise<ArrayBuffer>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.readAsArrayBuffer(blob)
  })
  const zip = await JSZip.loadAsync(bytes)

  expect(await zip.file('merged.md')!.async('string')).toBe('text '.repeat(100))
  expect(await zip.file('i/x.png')!.async('string')).toBe('y'.repeat(500))
  // Stored images appear byte for byte; the repetitive text is compressed
  const raw = new TextDecoder().decode(bytes)
  expect(raw).toContain('y'.repeat(500))
  expect(raw).not.toContain('text text text')
})
