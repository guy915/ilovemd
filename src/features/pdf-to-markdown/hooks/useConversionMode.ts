import { STORAGE_KEYS } from '../storageKeys'
import { getItem, setItem } from '@/lib/storage'
import { useLogs } from '@/features/diagnostics/LogContext'
import { useSavedState } from './useSavedState'

export type ConversionMode = 'free' | 'paid'

function loadMode(): ConversionMode | null {
  const saved = getItem(STORAGE_KEYS.MARKER_MODE)
  // 'local' and 'cloud' are the old names of the modes
  if (saved === 'free' || saved === 'local') return 'free'
  if (saved === 'paid' || saved === 'cloud') return 'paid'
  return null
}

const saveMode = (mode: ConversionMode) => setItem(STORAGE_KEYS.MARKER_MODE, mode)

interface UseConversionModeReturn {
  mode: ConversionMode
  setMode: (mode: ConversionMode) => void
  /** Whether the saved mode has been read: until then `mode` may not be the visitor's */
  mounted: boolean
}

/**
 * Custom hook for managing conversion mode state with localStorage persistence.
 * Handles SSR-safe mode loading and automatic persistence.
 */
export function useConversionMode(): UseConversionModeReturn {
  const { addLog } = useLogs()
  const [mode, setModeState, mounted] = useSavedState<ConversionMode>('free', loadMode, saveMode)

  const setMode = (newMode: ConversionMode) => {
    setModeState(newMode)
    addLog('info', `Switched to ${newMode === 'free' ? 'Free mode (Modal GPU)' : 'Paid mode (Marker API)'}`)
  }

  return { mode, setMode, mounted }
}
