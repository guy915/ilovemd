import { describe, expect, it } from 'vitest'
import { assignMarkdownNames, filterConvertibleFiles, leaveOutFolderPictures } from '@/lib/files'
import { readFileType, typeOfName } from './fileTypes'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG = [0xff, 0xd8, 0xff, 0xe0]
const WEBP = [...'RIFF\0\0\0\0WEBPVP8 '].map(char => char.charCodeAt(0))
const PDF = [...'%PDF-1.7'].map(char => char.charCodeAt(0))
const file = (name: string, bytes: number[] = []) => new File([new Uint8Array(bytes)], name)
const names = (files: File[]) => files.map(f => f.name)

describe('readFileType', () => {
  it.each([
    ['a.pdf', PDF, 'application/pdf'],
    ['a.PNG', PNG, 'image/png'],
    ['a.jpeg', JPEG, 'image/jpeg'],
    ['a.webp', WEBP, 'image/webp'],
    ['a JPG with a PNG name.png', JPEG, 'image/jpeg'],
    ['a.png', PDF, null],
    ['a.pdf', PNG, null],
    ['a.jpg', [], null],
  ])('%s', async (name, bytes, type) => {
    expect(await readFileType(file(name, bytes))).toBe(type)
  })
})

it.each([
  ['a.pdf', 'application/pdf'], ['a.png', 'image/png'], ['a.JPG', 'image/jpeg'], ['a.jpeg', 'image/jpeg'], ['a.webp', 'image/webp'],
])('typeOfName: %s', (name, type) => {
  expect(typeOfName(name)).toBe(type)
})

describe('pictures as input', () => {
  it('takes PDFs and pictures only', () => {
    expect(names(filterConvertibleFiles(['a.pdf', 'b.png', 'c.JPG', 'd.webp', 'e.gif', 'f.docx'].map(name => file(name)))))
      .toEqual(['a.pdf', 'b.png', 'c.JPG', 'd.webp'])
  })

  it('takes the pictures of a folder only if it has no PDFs', () => {
    expect(names(leaveOutFolderPictures([file('a.pdf'), file('cover.png')]))).toEqual(['a.pdf'])
    expect(names(leaveOutFolderPictures([file('1.jpg'), file('2.jpg')]))).toEqual(['1.jpg', '2.jpg'])
  })

  it('keeps output names apart', () => {
    const files = [file('scan.pdf'), file('scan.jpg'), file('scan.png')]
    expect([...assignMarkdownNames(files).values()]).toEqual(['scan.md', 'scan (1).md', 'scan (2).md'])
  })
})
