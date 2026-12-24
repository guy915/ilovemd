import { List, TextCard, TextLink, TextPage, TextSection } from '@/components/common/TextPage'
import { pageMetadata } from '@/lib/metadata'

export const metadata = pageMetadata({
  title: 'About',
  description: 'iLoveMD is a free website that converts PDF files to Markdown and merges Markdown files, without an account.',
  path: '/about',
})

export default function About() {
  return (
    <TextPage title="About iLoveMD" intro="Two simple tools for Markdown files, free and without an account.">
      <TextSection title="Why it exists">
        <p className="text-muted">
          Notes apps, AI assistants and static websites all work well with Markdown, but most documents are PDFs. iLoveMD
          converts them, and merges several Markdown files into one. It is inspired by
          iLovePDF, and has no connection with it.
        </p>
      </TextSection>

      <TextSection title="What to expect">
        <TextCard title="Free">
          <p>
            Free mode costs nothing, within <TextLink href="/help#limits">limits</TextLink>. Paid mode is faster and
            optional: it uses your own Datalab key, and Datalab bills you, not us.
          </p>
        </TextCard>
        <TextCard title="Private">
          <p>
            Merging happens in your browser. PDFs go to a converter, and the results are deleted automatically.
            See <TextLink href="/help#files">Help</TextLink>.
          </p>
        </TextCard>
      </TextSection>

      <TextSection title="How it works">
        <List items={[
          <><TextLink href="https://github.com/datalab-to/marker">Marker</TextLink>, an open-source program by Datalab, reads the PDFs. In Free mode it runs on our own converter, in Paid mode at Datalab.</>,
          'The website is built with Next.js, React and Tailwind CSS.',
        ]} />
      </TextSection>
    </TextPage>
  )
}
