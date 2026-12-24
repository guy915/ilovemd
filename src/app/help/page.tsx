import { List, TextCard, TextLink, TextPage, TextSection } from '@/components/common/TextPage'
import { pageMetadata } from '@/lib/metadata'

export const metadata = pageMetadata({
  title: 'Help',
  description: 'How to convert PDFs and pictures to Markdown and merge Markdown files with iLoveMD: options, limits, prices and fixes for common problems.',
  path: '/help',
})

export default function Help() {
  return (
    <TextPage title="Help" intro="How the tools work, and what to do when something goes wrong.">
      <TextSection title="PDF to Markdown">
        <TextCard title="Free or paid?">
          <List items={[
            'Free mode needs no key. It runs on our own converter, and has limits.',
            'Paid mode is faster and has no limits from us. It needs your own Datalab key. Datalab charges about $1.33, $4 or $10 per 1,000 pages, for Fast, Balanced or Accurate quality.',
          ]} />
        </TextCard>

        <TextCard title="How do I get a Datalab key?">
          <List ordered items={[
            <>Sign up at <TextLink href="https://www.datalab.to/app/keys">datalab.to</TextLink>.</>,
            'Create an API key and copy it.',
            'Choose Paid mode in the PDF tool and paste the key.',
          ]} />
        </TextCard>

        <TextCard title="What do the options do?">
          <List items={[
            'Pages to convert: only these pages, for example 1-5, 8. This is faster, and cheaper in Paid mode.',
            'Between pages: marks where each page of the PDF starts, with a line or with a line and the page number.',
            'Keep headers and footers: keeps the text that repeats at the top and bottom of pages.',
            'Leave out images: gives only text.',
            'Describe images: adds a description in words to each image. In Free mode, this needs Gemini.',
            'Improve with Gemini (Free mode): Google’s Gemini corrects headings, tables and difficult parts.',
            'Recheck equations (with Gemini): Gemini checks every separate equation, with one request for each.',
            'Quality (Paid mode): Fast is for simple PDFs, Accurate is for scans and complex tables.',
          ]} />
        </TextCard>

        <TextCard title="How do I use Gemini?">
          <p>
            Get a key at <TextLink href="https://aistudio.google.com/apikey">Google AI Studio</TextLink>, turn on Improve with
            Gemini, and paste the key. A free key allows 500 requests a day with Gemini 3.5 Flash-Lite, the
            model used here. A PDF takes about 1 request, plus 1 or 2 for each table. Parts of the PDF go to Google, which
            may use them to improve its products if your key is unpaid and you are outside Europe.
          </p>
        </TextCard>

        <TextCard title="Why did I get a ZIP file?">
          <p>
            When a PDF has images, or when you convert several PDFs, you get a ZIP with the Markdown files and folders of
            images. Keep them together, or the images won&apos;t show.
          </p>
        </TextCard>

        <TextCard title="What if I close the page?">
          <p>
            Open the PDF tool again in the same browser within 6 hours. Your finished results are still there, and PDFs that
            were already sent go on. PDFs that were still waiting are not sent: add those again.
          </p>
        </TextCard>

        <TextCard title="What if one PDF fails?">
          <p>The others go on. You can download the finished files at any time, and retry only the ones that failed.</p>
        </TextCard>
      </TextSection>

      <TextSection id="limits" title="Limits">
        <TextCard title="Free mode">
          <List items={[
            '20 files an hour from one network.',
            '150 files a day for all visitors together.',
            'A total conversion time per day and per month for all visitors together, because we pay for the computer.',
          ]} />
          <p>
            At the hourly limit, the other PDFs wait and go on by themselves while you keep the page open. At a daily or
            monthly limit, try again later or use Paid mode.
          </p>
        </TextCard>
        <TextCard title="Files">
          <p>You can convert PDFs and pictures (PNG, JPG or WebP), such as a photo of a page or a screenshot. A file can be up to 200 MB. You can merge up to 200 Markdown files at once.</p>
        </TextCard>
      </TextSection>

      <TextSection id="files" title="Where do my files go?">
        <TextCard title="PDFs and pictures">
          <p>
            In Free mode they go to our own converter at Modal, in Paid mode to Datalab. With Improve with Gemini, parts
            also go to Google. Our converter gives out the result for 6 hours, and Modal deletes it within 7 days.
            Datalab deletes results after about a day. Finished results also stay in your browser until you choose Clear
            results, or open the PDF tool more than 6 hours later.
          </p>
        </TextCard>
        <TextCard title="Markdown files and keys">
          <p>
            Files that you merge never leave your browser. API keys are saved only in your browser, and are sent along with
            the conversions that need them.
          </p>
        </TextCard>
      </TextSection>

      <TextSection title="Merge Markdown">
        <TextCard title="How do I change the order?">
          <p>
            Drag the files, use the arrow buttons on each file, or sort them by name. You can add the file name as a heading
            above each part, and choose what goes between the parts.
          </p>
        </TextCard>
      </TextSection>

      <TextSection title="Problems">
        <TextCard title="The conversion takes long">
          <List items={[
            'The first conversion in Free mode needs extra time, because the converter has to start.',
            'A long PDF can take many minutes. Convert only the pages that you need.',
            'Gemini makes a conversion slower, above all with many equations.',
          ]} />
        </TextCard>
        <TextCard title="My API key is not accepted">
          <List items={[
            'Copy the whole key again, without spaces.',
            'Check that you didn’t swap the Gemini key and the Datalab key.',
            <>For Datalab, check at <TextLink href="https://www.datalab.to/app/keys">datalab.to</TextLink> that the key still exists, and that it hasn&apos;t reached its spending limit.</>,
          ]} />
        </TextCard>
        <TextCard title="The result is empty or wrong">
          <List items={[
            'A PDF with a password can’t be converted. Save a copy without the password first.',
            'For scans with poor contrast, try Accurate quality in Paid mode.',
          ]} />
        </TextCard>
        <TextCard title="The download doesn’t start">
          <p>Your browser may ask if this site can download files. Allow it, and try again.</p>
        </TextCard>
      </TextSection>
    </TextPage>
  )
}
