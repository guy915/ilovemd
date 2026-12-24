import { ToolJsonLd } from '@/components/common/JsonLd'
import MergeMarkdownClient from '@/features/merge-markdown/MergeMarkdownClient'
import { pageMetadata } from '@/lib/metadata'
import { BASE_URL } from '@/lib/site'

const DESCRIPTION =
  'Merge up to 200 Markdown files into one. Drag them in order or sort them by name. Free, and your files never leave your browser.'

export const metadata = pageMetadata({
  title: 'Merge Markdown Files',
  description: DESCRIPTION,
  path: '/merge-markdown',
  previewTitle: 'Merge Markdown Files Online',
})

export default function MergeMarkdownPage() {
  return (
    <>
      <ToolJsonLd name="iLoveMD Merge Markdown" description={DESCRIPTION} url={`${BASE_URL}/merge-markdown`} />
      <MergeMarkdownClient />
    </>
  )
}
