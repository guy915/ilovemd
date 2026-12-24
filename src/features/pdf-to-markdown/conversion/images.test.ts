import { describe, it, expect } from 'vitest'
import { decodeImages } from './images'

describe('decodeImages', () => {
  it('makes blobs with a type from the name', () => {
    const { images, broken } = decodeImages({ 'a.PNG': btoa('abc'), 'b.jpeg': btoa('de'), c: '' })
    expect(Object.entries(images).map(([name, blob]) => [name, blob.type, blob.size])).toEqual([
      ['a.PNG', 'image/png', 3],
      ['b.jpeg', 'image/jpeg', 2],
      ['c', 'image/jpeg', 0],
    ])
    expect(broken).toEqual([])
  })

  it('leaves out and names broken images', () => {
    const { images, broken } = decodeImages({ 'a.png': '!!!', 'b.png': btoa('x') })
    expect(Object.keys(images)).toEqual(['b.png'])
    expect(broken).toEqual(['a.png'])
  })

  it('accepts no images', () => {
    expect(decodeImages()).toEqual({ images: {}, broken: [] })
  })
})
