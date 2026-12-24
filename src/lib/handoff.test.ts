import { expect, it } from 'vitest'
import { handOffFiles, offerToMerge, takeFiles, takeForMerge } from './handoff'

it('hands the files over once, in order', () => {
  const files = [{ name: 'b.md', content: 'b' }, { name: 'a.md', content: 'a' }]
  offerToMerge(files)

  expect(takeForMerge()).toEqual(files)
  expect(takeForMerge()).toEqual([])
})

it('keeps only the latest offer', () => {
  offerToMerge([{ name: 'old.md', content: '' }])
  offerToMerge([{ name: 'new.md', content: '' }])

  expect(takeForMerge().map((f) => f.name)).toEqual(['new.md'])
})

it('hands raw files to the named tool once', () => {
  const files = [new File(['x'], 'a.pdf')]
  handOffFiles('pdf', files)

  expect(takeFiles('merge')).toEqual([])
  expect(takeFiles('pdf')).toEqual(files)
  expect(takeFiles('pdf')).toEqual([])
})
