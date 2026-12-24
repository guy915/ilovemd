import { useEffect, useRef, useCallback } from 'react'
import { STORAGE_KEYS } from '../storageKeys'
import { isDatalabMode, MARKER_CONFIG } from '@/lib/marker/config'
import type { MarkerOptions } from '@/lib/marker/types'
import { getJSON, setJSON } from '@/lib/storage'
import { useLogs } from '@/features/diagnostics/LogContext'
import { useSavedState } from './useSavedState'

const saveOptions = (options: MarkerOptions) => setJSON(STORAGE_KEYS.MARKER_OPTIONS, options)

/** Saved options, which an older version of the page may have written */
function restoreOptions(saved: Partial<MarkerOptions>): MarkerOptions {
  const defaults = MARKER_CONFIG.DEFAULT_OPTIONS
  // Unknown keys, such as removed options, are dropped; missing ones use the defaults
  const options = Object.fromEntries(
    Object.entries(defaults).map(([key, fallback]) => [key, saved[key as keyof MarkerOptions] ?? fallback])
  ) as unknown as MarkerOptions
  // Before describe_images existed, disable_image_extraction meant "replace images with descriptions".
  // Keep the images: without a working Gemini key there would be neither.
  if (saved.describe_images === undefined) {
    options.describe_images = options.disable_image_extraction
    options.disable_image_extraction = false
  }
  // A mode that is no longer offered would be refused
  if (!isDatalabMode(options.datalab_mode)) options.datalab_mode = defaults.datalab_mode
  // A page range belongs to one document
  options.page_range = ''
  return options
}

interface UseConversionOptionsReturn {
  options: MarkerOptions
  handleOptionChange: (key: keyof MarkerOptions, value: boolean | string) => void
}

/**
 * Custom hook for managing conversion options with localStorage persistence.
 * Handles option loading, saving, and change logging.
 */
export function useConversionOptions(): UseConversionOptionsReturn {
  const { addLog } = useLogs()
  const [options, setOptions, loaded] = useSavedState(MARKER_CONFIG.DEFAULT_OPTIONS, () => {
    const saved = getJSON<Partial<MarkerOptions>>(STORAGE_KEYS.MARKER_OPTIONS)
    if (!saved) return null
    const restored = restoreOptions(saved)
    addLog('info', 'Loaded saved options from localStorage', { options: restored })
    return restored
  }, saveOptions)
  const prevOptionsRef = useRef<MarkerOptions>(options)

  // Log option changes using useEffect to avoid setState-during-render warning
  // This observes the committed state changes rather than calling addLog during render
  useEffect(() => {
    if (!loaded) return

    // Find which option changed by comparing with previous state
    const prev = prevOptionsRef.current
    const current = options

    for (const key in current) {
      const typedKey = key as keyof MarkerOptions
      if (prev[typedKey] !== current[typedKey]) {
        addLog('info', `Option changed: ${key}`, {
          newValue: current[typedKey],
          allOptions: current
        })
        break // Only log first change to avoid duplicate logs when multiple options change
      }
    }

    // Update ref for next comparison
    prevOptionsRef.current = options
  }, [options, loaded, addLog])

  const handleOptionChange = useCallback((key: keyof MarkerOptions, value: boolean | string) => {
    setOptions(prev => ({ ...prev, [key]: value }))
  }, [setOptions])

  return { options, handleOptionChange }
}
