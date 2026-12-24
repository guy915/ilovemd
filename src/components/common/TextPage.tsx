import Link from 'next/link'
import type { ReactNode } from 'react'

/** Layout and text styles of the pages that are mostly text: Help and About */
export function TextPage({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-7.5 sm:px-6">
      <h1 className="text-center text-[1.75rem] leading-9 text-ink md:text-[2.625rem] md:leading-13">{title}</h1>
      <p className="mx-auto mb-10 mt-1 max-w-[56ch] text-pretty text-center text-base text-muted md:text-xl lg:text-[1.375rem] lg:leading-8">{intro}</p>
      <div className="space-y-14">{children}</div>
    </div>
  )
}

/** `id` lets links point to this part */
export function TextSection({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className="mb-4 text-2xl text-ink">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

/** One question or topic with its answer */
export function TextCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-3 rounded-2xl border border-line bg-surface p-5 text-muted sm:p-6">
      <h3 className="text-lg font-medium text-ink">{title}</h3>
      {children}
    </div>
  )
}

export function List({ ordered = false, items }: { ordered?: boolean; items: ReactNode[] }) {
  const Tag = ordered ? 'ol' : 'ul'
  return (
    <Tag className={`${ordered ? 'list-decimal' : 'list-disc'} space-y-1.5 pl-5 text-muted`}>
      {items.map((item, index) => <li key={index}>{item}</li>)}
    </Tag>
  )
}

/** A link in running text. Addresses of other sites open in a new tab. */
export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  const className = 'text-accent-ink underline underline-offset-2 hover:no-underline'
  if (href.startsWith('/')) return <Link href={href} className={className}>{children}</Link>
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}
