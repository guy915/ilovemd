/** localStorage keys. Renaming one loses the saved settings of returning visitors. */
export const STORAGE_KEYS = {
  MARKER_OPTIONS: 'markerOptions',
  MARKER_MODE: 'markerMode', // 'free' | 'paid' (was 'local' | 'cloud')
  GEMINI_API_KEY: 'geminiApiKey', // For free mode with LLM enhancement
  MARKER_API_KEY: 'markerApiKey', // For paid mode (Marker API)
} as const
