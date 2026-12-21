const ALLOWED_TAGS = new Set([
  'a', 'b', 'blockquote', 'br', 'del', 'div', 'em', 'font', 'h1', 'h2', 'h3', 'hr', 'i', 'li', 'ol', 'p', 's', 'span', 'strong', 'u', 'ul',
])
const ALLOWED_FONTS = new Set(['Arial', 'Georgia', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'monospace', 'sans-serif', 'serif'])
const FONT_SIZES = ['', '10px', '12px', '14px', '16px', '20px', '26px', '34px']

function safeColor(value: string) {
  const color = value.trim()
  return /^#[\da-f]{3,8}$/i.test(color) ||
    /^(?:rgb|hsl)a?\([\d.%+\-/,\s]+\)$/i.test(color)
    ? color
    : ''
}

function appendSanitized(source: Node, target: HTMLElement, document: Document) {
  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      target.appendChild(document.createTextNode(child.textContent ?? ''))
      continue
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue

    const element = child as HTMLElement
    const tag = element.tagName.toLowerCase()
    if (!ALLOWED_TAGS.has(tag)) {
      appendSanitized(element, target, document)
      continue
    }

    const cleanTag = tag === 'font' ? 'span' : tag
    const clean = document.createElement(cleanTag)
    if (tag === 'font') {
      const family = element.getAttribute('face')?.replace(/["']/g, '')
      if (family && ALLOWED_FONTS.has(family)) clean.style.fontFamily = family
      const size = Number(element.getAttribute('size'))
      if (FONT_SIZES[size]) clean.style.fontSize = FONT_SIZES[size]
      const color = safeColor(element.getAttribute('color') ?? '')
      if (color) clean.style.color = color
    }
    if (tag === 'ul' && element.classList.contains('arrow-list')) clean.className = 'arrow-list'
    if (tag === 'a') {
      const href = element.getAttribute('href') ?? ''
      try {
        const url = new URL(href)
        if (url.protocol === 'http:' || url.protocol === 'https:') {
          clean.setAttribute('href', url.toString())
          clean.setAttribute('target', '_blank')
          clean.setAttribute('rel', 'noreferrer')
        }
      } catch {
        if (href.startsWith('/calendar?edit=')) clean.setAttribute('href', href)
      }
    }

    const sourceStyle = element.style
    const fontFamily = sourceStyle.fontFamily.replace(/["']/g, '')
    if (fontFamily && ALLOWED_FONTS.has(fontFamily)) clean.style.fontFamily = fontFamily
    if (FONT_SIZES.includes(sourceStyle.fontSize)) clean.style.fontSize = sourceStyle.fontSize
    const color = safeColor(sourceStyle.color)
    if (color) clean.style.color = color
    const backgroundColor = safeColor(sourceStyle.backgroundColor)
    if (backgroundColor) clean.style.backgroundColor = backgroundColor
    if (['left', 'center', 'right', 'justify'].includes(sourceStyle.textAlign)) {
      clean.style.textAlign = sourceStyle.textAlign
    }

    target.appendChild(clean)
    appendSanitized(element, clean, document)
  }
}

export function sanitizeScriptHtml(html: string) {
  if (typeof DOMParser === 'undefined' || !html) return ''
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const cleanDocument = document.implementation.createHTMLDocument('')
  const cleanBody = cleanDocument.body
  appendSanitized(parsed.body, cleanBody, cleanDocument)
  if (!cleanBody.textContent?.trim() && !cleanBody.querySelector('hr')) return ''
  return cleanBody.innerHTML
}
