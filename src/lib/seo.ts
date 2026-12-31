export const SITE_URL = 'https://cloudfileconverterpro.com'
export const DEFAULT_OG_IMAGE = `${SITE_URL}/og-image.png`

export type SeoOptions = {
  title: string
  description: string
  path: string
  noindex?: boolean
  ogType?: 'website' | 'article'
  jsonLd?: Record<string, unknown>
}

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  let tag = document.head.querySelector(`meta[${attr}="${key}"]`)
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attr, key)
    document.head.appendChild(tag)
  }
  tag.setAttribute('content', content)
}

function setCanonical(url: string) {
  let link = document.head.querySelector('link[rel="canonical"]')
  if (!link) {
    link = document.createElement('link')
    link.setAttribute('rel', 'canonical')
    document.head.appendChild(link)
  }
  link.setAttribute('href', url)
}

export function applyPageSeo({
  title,
  description,
  path,
  noindex = false,
  ogType = 'website',
  jsonLd,
}: SeoOptions): () => void {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const canonicalUrl = `${SITE_URL}${normalizedPath}`

  document.title = title
  setMeta('name', 'description', description)
  setMeta('name', 'robots', noindex ? 'noindex,follow' : 'index,follow')
  setCanonical(canonicalUrl)

  setMeta('property', 'og:type', ogType)
  setMeta('property', 'og:title', title)
  setMeta('property', 'og:description', description)
  setMeta('property', 'og:url', canonicalUrl)
  setMeta('property', 'og:image', DEFAULT_OG_IMAGE)

  setMeta('name', 'twitter:title', title)
  setMeta('name', 'twitter:description', description)
  setMeta('name', 'twitter:image', DEFAULT_OG_IMAGE)

  const scriptId = 'route-jsonld'
  document.getElementById(scriptId)?.remove()
  if (jsonLd) {
    const script = document.createElement('script')
    script.id = scriptId
    script.type = 'application/ld+json'
    script.textContent = JSON.stringify(jsonLd)
    document.head.appendChild(script)
  }

  return () => {
    document.getElementById(scriptId)?.remove()
  }
}
