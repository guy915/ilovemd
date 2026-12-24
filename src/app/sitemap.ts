import type { MetadataRoute } from 'next'
import { BASE_URL } from '@/lib/site'

const PATHS = ['', '/pdf-to-markdown', '/merge-markdown', '/help', '/about']

export default function sitemap(): MetadataRoute.Sitemap {
  return PATHS.map((path) => ({ url: `${BASE_URL}${path}` }))
}
