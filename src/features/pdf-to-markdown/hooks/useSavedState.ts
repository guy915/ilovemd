import { useState, useEffect, useCallback, useSyncExternalStore } from 'react'

/**
 * A setting kept between visits: what the visitor has edited, else what is saved, else the
 * default. Nothing is saved before storage has been read, so a default never overwrites it.
 * @param load - Run once per mount, in an effect, so the first render matches the server's
 * @param save - Must be the same function on every render
 * @returns The value, its setter, and whether storage has been read
 */
export function useSavedState<T>(fallback: T, load: () => T | null, save: (value: T) => void) {
  const [store] = useState(() => {
    let snapshot: { saved: T | null } | null = null
    return {
      subscribe: (notify: () => void) => {
        if (!snapshot) {
          snapshot = { saved: load() }
          notify()
        }
        return () => {}
      },
      getSnapshot: () => snapshot
    }
  })
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, () => null)
  const [edited, setEdited] = useState<T | null>(null)

  const loaded = snapshot !== null
  const initial = snapshot?.saved ?? fallback
  const value = edited ?? initial

  useEffect(() => {
    if (loaded) save(value)
  }, [loaded, value, save])

  const setValue = useCallback((next: T | ((current: T) => T)) => {
    setEdited(current => typeof next === 'function' ? (next as (current: T) => T)(current ?? initial) : next)
  }, [initial])

  return [value, setValue, loaded] as const
}
