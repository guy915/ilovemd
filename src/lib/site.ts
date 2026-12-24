/** Site-wide facts: address and tools */

export const BASE_URL = 'https://ilovemd.app'

/** Drawn by components/common/ToolIcon.tsx */
export type ToolIconName = 'convert' | 'merge'

export interface ToolCard {
  title: string
  description: string
  href: string
  icon: ToolIconName
}

export const TOOLS: readonly (ToolCard & { /** For its button on the first screen */ short: string })[] = [
  {
    title: 'PDF to Markdown',
    description: 'One PDF, a picture of a page or a whole folder.',
    short: 'PDFs, pictures and whole folders.',
    href: '/pdf-to-markdown',
    icon: 'convert',
  },
  {
    title: 'Merge Markdown',
    description: 'Many files into one, without leaving your browser.',
    short: 'Many files into one, in your order.',
    href: '/merge-markdown',
    icon: 'merge',
  },
]
