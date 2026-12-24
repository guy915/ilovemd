import { MB } from '@/lib/format'

export const MERGE_LIMITS = {
  /** Browsers can't hold a text string much larger than ~512 MB, and the merged file is one string */
  MAX_FILE_SIZE: 500 * MB,
  MAX_TOTAL_SIZE: 500 * MB,
  MAX_FILES: 200,
} as const
