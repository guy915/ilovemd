'use client'

import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/classNames'

/** A swing that dies out, and the line that it stays under */
const at = (x: number, y: number) => `${x} ${y.toFixed(1)}`
const TIMES = Array.from({ length: 98 }, (_, i) => 4 + i * 4)
const SWING = `M${TIMES.map((x) => at(x, 52 - 46 * Math.exp(-x / 170) * Math.cos(x / 20))).join('L')}`
const LIMIT = `M${TIMES.map((x) => at(x, 52 - 46 * Math.exp(-x / 170))).join('L')}`

/** Each part of the sample page: as it is printed, what it becomes, and the Markdown */
const PARTS: { name: string; result: string; pdf: ReactNode; markdown: string }[] = [
  {
    name: 'Headings',
    result: 'Large type becomes a heading of the right level.',
    pdf: <p className="text-[1.45em] font-bold leading-tight">3.4 Damped oscillation</p>,
    markdown: '## 3.4 Damped oscillation',
  },
  {
    name: 'Text',
    result: 'Lines are joined into paragraphs again. Bold and italic stay.',
    pdf: (
      <p className="leading-snug">
        Friction takes <b>energy</b> from the spring. Each swing is smaller than the last, by a factor set by <i>γ</i>.
      </p>
    ),
    markdown: `Friction takes **energy** from
the spring. Each swing is
smaller than the last, by a
factor set by $\\gamma$.`,
  },
  {
    name: 'Formulas',
    result: 'Math becomes LaTeX, which Obsidian, GitHub and AI chats can read.',
    pdf: (
      <p className="flex items-center justify-center gap-2 text-[1.15em]" role="math" aria-label="omega zero equals the square root of k over m">
        <span><i>ω</i><sub>0</sub> =</span>
        <svg viewBox="0 0 10 20" preserveAspectRatio="none" fill="none" stroke="currentColor" className="-mr-2 w-3.5 self-stretch">
          <path vectorEffect="non-scaling-stroke" d="m0 12 2-1 3 8L10 0" />
        </svg>
        <span className="inline-flex flex-col items-center border-t border-current px-1 leading-snug">
          <span className="border-b border-current px-2"><i>k</i></span>
          <span className="px-2"><i>m</i></span>
        </span>
      </p>
    ),
    markdown: '$$\\omega_0 = \\sqrt{\\frac{k}{m}}$$',
  },
  {
    name: 'Images',
    result: 'Pictures are saved as files, and the Markdown links to them.',
    pdf: (
      <svg viewBox="0 0 400 104" className="block w-full" role="img" aria-label="Chart of a swing that gets smaller">
        <path className="fill-(--print-soft)" d="M0 0h400v104H0z" />
        <path className="stroke-(--page-line)" strokeOpacity="0.75" d="M0 26h400M0 52h400M0 78h400" />
        <path className="stroke-(--print-pink)" fill="none" strokeWidth="4" strokeLinecap="round" d={LIMIT} />
        <path className="stroke-(--print)" fill="none" strokeWidth="4" strokeLinecap="round" d={SWING} />
      </svg>
    ),
    markdown: '![Swing against time](fig-3.png)',
  },
  {
    name: 'Tables',
    result: 'Rows and columns stay rows and columns.',
    pdf: (
      <table className="w-full text-left">
        <thead>
          <tr className="border-y-2 border-current"><th className="py-0.5">Spring</th><th><i>k</i> (N/m)</th></tr>
        </thead>
        <tbody>
          <tr><td className="pt-0.5">Soft</td><td>12</td></tr>
          <tr className="border-b-2 border-current"><td className="pb-0.5">Stiff</td><td>85</td></tr>
        </tbody>
      </table>
    ),
    markdown: `| Spring | $k$ (N/m) |
|--------|-----------|
| Soft   | 12        |
| Stiff  | 85        |`,
  },
]

/** The marks of Markdown and math in blue, the words in ink */
function Marked({ text }: { text: string }) {
  return text
    .split(/(^#+|^- \[[ x]\]|^```\w*|\*\*|\$\$?|\||-{3,}|!\[|\]\(|\)$|\\[a-z]+|[{}_])/gm)
    .map((part, i) => (i % 2 ? <span key={i} className="text-(--md-mark)">{part}</span> : part))
}

/** More of the same page, where it lies on the desk of a tool and runs off the screen */
const REST: { pdf: ReactNode; markdown: string }[] = [
  { pdf: <p className="text-[1.15em] font-bold">Energy</p>, markdown: '### Energy' },
  {
    pdf: <p className="leading-snug">The energy falls twice as fast as the height of the swings, because it depends on the square of that height.</p>,
    markdown: `The energy falls twice as fast as
the height of the swings, because
it depends on the square of that
height.`,
  },
  {
    pdf: <p className="text-center text-[1.15em]"><i>E</i> = <i>E</i><sub>0</sub> <i>e</i><sup>−2<i>γt</i></sup></p>,
    markdown: '$$E = E_0 e^{-2\\gamma t}$$',
  },
  { pdf: <p className="text-[1.15em] font-bold">Three cases</p>, markdown: '### Three cases' },
  {
    pdf: (
      <ol className="list-decimal space-y-1 pl-5 leading-snug">
        <li><b>Light:</b> it swings, and slowly comes to rest.</li>
        <li><b>Critical:</b> it comes to rest in the shortest time, without a swing.</li>
        <li><b>Heavy:</b> it creeps back.</li>
      </ol>
    ),
    markdown: `1. **Light:** it swings, and
   slowly comes to rest.
2. **Critical:** it comes to rest
   in the shortest time, without
   a swing.
3. **Heavy:** it creeps back.`,
  },
  { pdf: <p className="text-[1.15em] font-bold">In practice</p>, markdown: '### In practice' },
  {
    pdf: (
      <p className="leading-snug">
        The dampers of a car are close to critical. After a bump, the car must not keep swinging, but it must not be
        stiff either. A door closer is a little heavier, so that the door never slams. A tuning fork is very light: you
        can hear it for many seconds.
      </p>
    ),
    markdown: `The dampers of a car are close to
critical. After a bump, the car
must not keep swinging, but it
must not be stiff either.

A door closer is a little heavier,
so that the door never slams. A
tuning fork is very light: you can
hear it for many seconds.`,
  },
]

const NOTES = [
  '# Study plan',
  '- [x] Read chapter 5\n- [x] Watch lecture 9\n- [ ] Make exercises 1 to 8',
  '## Binary search',
  `\`\`\`python
def find(items, x):
    lo, hi = 0, len(items)
    while lo < hi:
        mid = (lo + hi) // 2
        if items[mid] < x:
            lo = mid + 1
        else:
            hi = mid
    return lo
\`\`\``,
  'It halves the list at every step,\nso a million items take 20 steps.',
  '## How fast is it?',
  `| Search | Steps      |
|--------|------------|
| Linear | $n$        |
| Binary | $\\log_2 n$ |
| Hash   | about 1    |`,
  '> The list must be **sorted**, or\n> the answer is wrong.',
  '## Questions for the lab',
  '1. What if `x` is missing?\n2. Where do equal items go?\n3. Why is `hi` not `len - 1`?',
  '## Next week',
  '- [ ] Trees and heaps\n- [ ] Hand in assignment 3\n- [ ] Ask about the exam',
]

const sheet = (texts: string[]) => texts.map((text) => <code key={text} className="block whitespace-pre-wrap"><Marked text={text} /></code>)

/** Whole pages, as pictures on the desk of a tool: the sample page, what it becomes, and another file */
export const SamplePdf = () => [...PARTS, ...REST].map(({ pdf, markdown }) => <div key={markdown}>{pdf}</div>)
export const SampleMarkdown = () => sheet([...PARTS, ...REST].map(({ markdown }) => markdown))
export const SampleNotes = () => sheet(NOTES)

/**
 * A PDF page next to its Markdown, cut into the same parts. Picking a part lifts it off both pages.
 * A phone shows one pair of parts at a time.
 */
export default function ConversionSample() {
  const [active, setActive] = useState(2)

  return (
    <>
      <div role="group" aria-label="Part of the page" className="mt-7 flex flex-wrap justify-center gap-3 md:gap-4">
        {PARTS.map(({ name }, i) => (
          <button
            key={name}
            type="button"
            aria-pressed={i === active}
            onClick={() => setActive(i)}
            className="min-h-8.5 rounded-full border border-line bg-surface px-4 font-medium text-ink transition-[background-color,border-color,color] duration-200 hover:border-ink aria-pressed:border-night aria-pressed:bg-night aria-pressed:text-night-ink pointer-coarse:min-h-11 dark:aria-pressed:border-ink dark:aria-pressed:bg-ink dark:aria-pressed:text-canvas"
          >
            {name}
          </button>
        ))}
      </div>
      <p aria-live="polite" className="mx-auto mt-5 min-h-14 max-w-[52ch] text-center text-lg text-muted sm:min-h-7">{PARTS[active].result}</p>

      <div className="sample mt-5 grid gap-3 md:mt-8 md:grid-cols-2 md:gap-10 lg:gap-16">
        <figure className="min-w-0">
          <figcaption className="mb-3 text-center text-lg font-medium">Your PDF</figcaption>
          <div className="sample-page bg-page font-serif text-page-ink">
            {PARTS.map(({ name, pdf }, i) => (
              <div
                key={name}
                className={cn('sample-part bg-page', i === active && 'is-up')}
                onPointerEnter={(event) => event.pointerType === 'mouse' && setActive(i)}
              >
                {pdf}
              </div>
            ))}
          </div>
        </figure>
        <figure className="min-w-0">
          <figcaption className="mb-3 text-center text-lg font-medium">Your Markdown</figcaption>
          <pre
            tabIndex={0}
            role="region"
            aria-label="Markdown made from the sample page"
            className="sample-page sample-md overflow-x-clip bg-md font-mono text-md-ink"
          >
            {PARTS.map(({ name, markdown }, i) => (
              <code
                key={name}
                className={cn('sample-part bg-md', i === active && 'is-up')}
                onPointerEnter={(event) => event.pointerType === 'mouse' && setActive(i)}
              >
                <Marked text={markdown} />
                {'\n'}
              </code>
            ))}
          </pre>
        </figure>
      </div>
    </>
  )
}
