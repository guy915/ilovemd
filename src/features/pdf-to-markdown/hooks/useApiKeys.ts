import { STORAGE_KEYS } from '../storageKeys'
import { getItem, setItem } from '@/lib/storage'
import { useLogs } from '@/features/diagnostics/LogContext'
import { useSavedState } from './useSavedState'

const saveMarkerKey = (key: string) => setItem(STORAGE_KEYS.MARKER_API_KEY, key)
const saveGeminiKey = (key: string) => setItem(STORAGE_KEYS.GEMINI_API_KEY, key)

interface UseApiKeysReturn {
  apiKey: string
  setApiKey: (key: string) => void
  geminiApiKey: string
  setGeminiApiKey: (key: string) => void
  /** Whether the saved keys have been read */
  loaded: boolean
}

/**
 * Custom hook for managing API keys with localStorage persistence.
 * Handles loading and saving of Marker API key and Gemini API key.
 */
export function useApiKeys(): UseApiKeysReturn {
  const { addLog } = useLogs()

  const [apiKey, setApiKey, loaded] = useSavedState('', () => {
    const saved = getItem(STORAGE_KEYS.MARKER_API_KEY)
    if (saved) addLog('info', 'Loaded saved Marker API key from localStorage')
    return saved
  }, saveMarkerKey)

  const [geminiApiKey, setGeminiApiKey] = useSavedState('', () => {
    const saved = getItem(STORAGE_KEYS.GEMINI_API_KEY)
    if (saved) addLog('info', 'Loaded saved Gemini API key from localStorage')
    return saved
  }, saveGeminiKey)

  return { apiKey, setApiKey, geminiApiKey, setGeminiApiKey, loaded }
}
