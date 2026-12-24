/** Structured data for search engines */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  // "<" escaped, so that no text can close the script element
  const json = JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c')
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />
}

/** A free tool that runs in the browser */
export function ToolJsonLd({ name, description, url }: { name: string; description: string; url: string }) {
  return (
    <JsonLd
      data={{
        '@type': 'WebApplication',
        name,
        description,
        url,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Any',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      }}
    />
  )
}
