/**
 * Browser storage that never throws: reads give null and writes false when storage is
 * missing (on the server), blocked or full.
 */
export function createStorage(kind: 'localStorage' | 'sessionStorage') {
  // Looked up on each call, inside the caller's try: where the browser blocks storage,
  // merely reading window.localStorage throws
  const find = (): Storage | undefined => (typeof window === 'undefined' ? undefined : window[kind])

  function getItem(key: string): string | null {
    try {
      return find()?.getItem(key) ?? null
    } catch (error) {
      console.warn(`Failed to read "${key}" from ${kind}:`, error)
      return null
    }
  }

  // Failed writes are silent: a full storage is expected now and then
  function write(action: (storage: Storage) => void): boolean {
    try {
      const storage = find()
      if (!storage) return false
      action(storage)
      return true
    } catch {
      return false
    }
  }

  const setItem = (key: string, value: string) => write(storage => storage.setItem(key, value))
  const removeItem = (key: string) => write(storage => storage.removeItem(key))

  function getJSON<T>(key: string): T | null {
    const value = getItem(key)
    if (!value) return null

    try {
      return JSON.parse(value) as T
    } catch (error) {
      console.error(`Failed to parse the JSON saved as "${key}":`, error)
      return null
    }
  }

  function setJSON<T>(key: string, value: T): boolean {
    try {
      return setItem(key, JSON.stringify(value))
    } catch (error) {
      console.error(`Failed to turn "${key}" into JSON:`, error)
      return false
    }
  }

  return { getItem, setItem, removeItem, getJSON, setJSON }
}

export const { getItem, setItem, removeItem, getJSON, setJSON } = createStorage('localStorage')

export const sessionStore = createStorage('sessionStorage')
