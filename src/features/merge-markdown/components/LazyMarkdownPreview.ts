import dynamic from 'next/dynamic'

/** Loaded with the first file: the Markdown and math renderer is by far the largest script of the site */
export const LazyMarkdownPreview = dynamic(
  () => import('./MarkdownPreview').then((module) => module.MarkdownPreview),
  { ssr: false }
)
