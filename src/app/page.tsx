import type { Metadata } from 'next'
import ConversionSample from '@/components/home/ConversionSample'
import HomeDrop from '@/components/home/HomeDrop'
import PaperPile from '@/components/home/PaperPile'
import ToolLink from '@/components/home/ToolLink'
import { JsonLd } from '@/components/common/JsonLd'
import { pageMetadata } from '@/lib/metadata'
import { BASE_URL, TOOLS } from '@/lib/site'

const TITLE = 'iLoveMD - Free PDF to Markdown Converter'

export const metadata: Metadata = {
  ...pageMetadata({
    title: TITLE,
    description: 'Turn PDFs into Markdown with tables, formulas and images, and merge Markdown files. Free, without an account.',
    path: '/',
    previewTitle: TITLE,
  }),
  title: { absolute: TITLE },
}

const LIMITS = [
  ['200 MB', 'for each PDF'],
  ['200 files', 'in one merged file'],
  ['No account', 'and nothing to pay'],
  ['In your browser', 'for merging, nothing is uploaded'],
] as const

const HEADING = 'text-[1.75rem] leading-9 md:text-[2.625rem] md:leading-13'

export default function Home() {
  return (
    <>
      <JsonLd data={{ '@type': 'WebSite', name: 'iLoveMD', url: BASE_URL }} />
      <HomeDrop>
        <h1 className="text-[2.5rem] leading-[1.05] tracking-[-0.02em] sm:text-7xl md:text-[2.625rem] lg:text-[3.5rem] xl:text-[5.25rem]">Turn PDFs into Markdown</h1>
        <p className="mt-4 max-w-[42ch] text-balance text-lg leading-7 sm:mt-6 sm:text-xl sm:leading-8">
          Free, with no account. Tables, formulas and images come along.
        </p>
      </HomeDrop>

      <section className="mx-auto w-full max-w-[84rem] px-5 py-16 sm:px-8 md:py-24">
        <h2 className={`${HEADING} text-center`}>What you get</h2>
        <ConversionSample />
      </section>

      <section className="overflow-clip bg-surface">
        <div className="mx-auto grid w-full max-w-[84rem] items-center gap-x-10 px-5 py-14 sm:px-8 md:grid-cols-[1.1fr_1fr] md:py-20">
          <div>
            <h2 className={HEADING}>Bring the whole folder</h2>
            <p className="mt-4 max-w-[46ch] text-pretty text-lg leading-7 text-muted">
              Drop one file or a whole semester. One bad file doesn’t stop the rest.
            </p>
            <dl className="mt-8 grid max-w-[36rem] grid-cols-2 gap-x-8 gap-y-6 sm:mt-10">
              {LIMITS.map(([value, meaning]) => (
                <div key={value} className="flex flex-col-reverse justify-end">
                  <dt className="mt-1 text-pretty text-muted">{meaning}</dt>
                  <dd className="text-xl font-semibold leading-tight sm:text-[1.75rem]">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <PaperPile />
        </div>
      </section>

      <section aria-label="Start a tool" className="mx-auto grid w-full max-w-[84rem] gap-5 px-5 py-16 sm:px-8 md:grid-cols-2 md:py-24">
        {TOOLS.map((tool) => <ToolLink key={tool.href} {...tool} />)}
      </section>
    </>
  )
}
