/** Moves an item to another place in a list. Returns the same array when nothing moves, so callers can tell. */
export function moveItem<T>(items: T[], item: T, toIndex: number): T[] {
  const from = items.indexOf(item)
  if (from === -1 || toIndex < 0 || toIndex >= items.length || toIndex === from) return items
  const moved = [...items]
  moved.splice(toIndex, 0, ...moved.splice(from, 1))
  return moved
}
