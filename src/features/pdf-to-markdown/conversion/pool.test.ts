import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createPool } from './pool'
import type { BatchPolicy } from './types'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

function setup(policy: Partial<BatchPolicy> = {}) {
  const started: string[] = []
  const ends = new Map<string, () => void>()
  const onIdle = vi.fn()
  const pool = createPool(
    { maxConcurrent: 3, maxRetries: 0, ...policy },
    id => {
      started.push(id)
      return new Promise<void>(resolve => ends.set(id, resolve))
    },
    onIdle
  )
  const end = async (id: string) => {
    ends.get(id)!()
    await advance()
  }
  return { pool, started, onIdle, end }
}

const ids = ['a', 'b', 'c', 'd', 'e']

it('runs at most maxConcurrent, and reports idle at the end', async () => {
  const { pool, started, onIdle, end } = setup()
  pool.add(ids)
  expect(started).toEqual(['a', 'b', 'c'])
  await end('b')
  expect(started).toEqual(['a', 'b', 'c', 'd'])
  for (const id of ['a', 'c', 'd']) await end(id)
  expect(onIdle).not.toHaveBeenCalled()
  await end('e')
  expect(onIdle).toHaveBeenCalledTimes(1)
})

it('starts items that are added while others run', async () => {
  const { pool, started } = setup({ maxConcurrent: 2 })
  pool.add(['a'])
  pool.add(['b', 'c'])
  expect(started).toEqual(['a', 'b'])
})

describe('pause', () => {
  it('starts nothing until the time, even with timers longer than one step', async () => {
    const { pool, started } = setup()
    pool.pause(Date.now() + 100_000)
    pool.add(['a'])
    await advance(99_999)
    expect(started).toEqual([])
    await advance(1)
    expect(started).toEqual(['a'])
  })

  it('waits for ever with Infinity, and goes on with pause(0)', async () => {
    const { pool, started } = setup()
    pool.pause(Infinity)
    pool.add(['a'])
    await advance(10 * 3600_000)
    expect(started).toEqual([])
    pool.pause(0)
    expect(started).toEqual(['a'])
  })

  it('runs an item that was put back before the others', async () => {
    const { pool, started, onIdle, end } = setup({ maxConcurrent: 1 })
    pool.add(['a', 'b'])
    pool.putBack('a')
    pool.pause(Date.now() + 1000)
    await end('a')
    expect(onIdle).not.toHaveBeenCalled()
    await advance(1000)
    expect(started).toEqual(['a', 'a'])
  })
})

describe('drain and settle', () => {
  it('empties the queue while running items go on', async () => {
    const { pool, started, onIdle, end } = setup({ maxConcurrent: 1 })
    pool.add(ids)
    expect(pool.drain()).toEqual(['b', 'c', 'd', 'e'])
    pool.settle()
    expect(onIdle).not.toHaveBeenCalled()
    await end('a')
    expect(onIdle).toHaveBeenCalledTimes(1)
    expect(started).toEqual(['a'])
  })

  it('reports idle when nothing ran', () => {
    const { pool, onIdle } = setup()
    pool.pause(Infinity)
    pool.add(['a'])
    pool.settle()
    expect(onIdle).not.toHaveBeenCalled()
    pool.drain()
    pool.settle()
    expect(onIdle).toHaveBeenCalledTimes(1)
  })
})
