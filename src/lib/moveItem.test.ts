import { describe, expect, it } from 'vitest'
import { moveItem } from './moveItem'

describe('moveItem', () => {
  const items = ['a', 'b', 'c']

  it.each([
    ['a', 2, ['b', 'c', 'a']],
    ['c', 0, ['c', 'a', 'b']],
    ['b', 2, ['a', 'c', 'b']],
  ])('moves %s to index %i', (item, toIndex, expected) => {
    expect(moveItem(items, item, toIndex)).toEqual(expected)
    expect(items).toEqual(['a', 'b', 'c'])
  })

  it.each([
    ['unknown', 0],
    ['a', -1],
    ['a', 3],
    ['b', 1],
  ])('returns the same array for %s to %i', (item, toIndex) => {
    expect(moveItem(items, item, toIndex)).toBe(items)
  })
})
