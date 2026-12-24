// Shared types for merge-markdown functionality

export interface MarkdownFile {
  id: string
  file: File
  content: string
  /** Keyed by the path used in the content's links; only files handed over from a conversion have them */
  images?: Record<string, Blob>
}

export type SortMode = 'none' | 'alphabetical' | 'reverseAlphabetical'

export type SeparatorStyle = 'newline' | 'page-break'

export interface MergeOptions {
  separator: SeparatorStyle
  addHeaders: boolean
}

/** Something went wrong; shown to the user above the file grid */
export interface Notice {
  title: string
  messages: string[]
}
