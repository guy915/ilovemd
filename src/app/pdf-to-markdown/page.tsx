import { ToolJsonLd } from '@/components/common/JsonLd'
import PdfToMarkdownClient from '@/features/pdf-to-markdown/PdfToMarkdownClient'
import { pageMetadata } from '@/lib/metadata'
import { BASE_URL } from '@/lib/site'

const DESCRIPTION =
  'Convert one PDF or a whole folder to clean Markdown, with tables, formulas and images. Also reads scanned PDFs and photos of pages. Free, without an account.'

export const metadata = pageMetadata({
  title: 'PDF to Markdown Converter',
  description: DESCRIPTION,
  path: '/pdf-to-markdown',
  previewTitle: 'PDF to Markdown Converter - Free, with tables and formulas',
})

export default function PdfToMarkdownPage() {
  return (
    <>
      <ToolJsonLd name="iLoveMD PDF to Markdown" description={DESCRIPTION} url={`${BASE_URL}/pdf-to-markdown`} />
      <PdfToMarkdownClient />
    </>
  )
}
