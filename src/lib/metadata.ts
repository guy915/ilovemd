import type { Metadata } from 'next'

interface PageMetadata {
  /** The browser tab gets " | iLoveMD" added */
  title: string
  description: string
  path: string
  /** Title of link previews, when it should say more than the tab */
  previewTitle?: string
}

/** Metadata of one page: search results, canonical address and link previews */
export function pageMetadata({ title, description, path, previewTitle = `${title} | iLoveMD` }: PageMetadata): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    // A page's openGraph and twitter replace the root ones, so everything is repeated here
    openGraph: {
      title: previewTitle,
      description,
      url: path,
      siteName: 'iLoveMD',
      type: 'website',
      images: ['/opengraph-image'],
    },
    twitter: { card: 'summary_large_image', title: previewTitle, description, images: ['/opengraph-image'] },
  }
}
