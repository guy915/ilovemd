import { SampleMarkdown, SampleNotes, SamplePdf } from '@/components/home/ConversionSample'

/** For show, on both sides of the sheet: a PDF and what it becomes, or two different Markdown files */
export default function LoosePages({ from }: { from: 'pdf' | 'markdown' }) {
  return (
    <div aria-hidden="true" className="contents">
      {from === 'pdf' ? (
        <div className="loose is-left bg-page font-serif text-page-ink"><SamplePdf /></div>
      ) : (
        <pre className="loose is-left bg-md font-mono text-md-ink"><SampleMarkdown /></pre>
      )}
      <pre className="loose is-right bg-md font-mono text-md-ink">{from === 'pdf' ? <SampleMarkdown /> : <SampleNotes />}</pre>
    </div>
  )
}
