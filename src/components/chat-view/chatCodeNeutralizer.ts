import inertLanguages from './inertCodeBlockLanguages.json'

export const CHAT_MARKDOWN_SCOPE = 'verbex-markdown-rendered'

const EXACT_LANGUAGES = new Set(
  inertLanguages.exact.map((lang) => lang.toLowerCase()),
)
const LANGUAGE_PREFIXES = inertLanguages.prefixes.map((prefix) =>
  prefix.toLowerCase(),
)
const MARKER_CLASSES = inertLanguages.markerClasses.filter(
  (cls) => cls.trim().length > 0,
)
const INLINE_COMMAND_OPENERS = inertLanguages.inlineCommandOpeners
  .filter((opener) => opener.trim().length > 0)
  .sort((a, b) => b.length - a.length)
const LANGUAGE_PREFIX = 'language-'

const chatRenderContainers = new WeakSet<HTMLElement>()
const inertTokens = new WeakSet<HTMLElement>()

export function registerChatRenderContainer(el: HTMLElement): void {
  chatRenderContainers.add(el)
}

export function isInChatRenderContainer(el: HTMLElement | null): boolean {
  let current: HTMLElement | null = el
  while (current) {
    if (chatRenderContainers.has(current)) return true
    current = current.parentElement
  }
  return false
}

function isInertCodeBlockLanguage(lang: string): boolean {
  if (!lang) return false
  const lower = lang.toLowerCase()
  if (EXACT_LANGUAGES.has(lower)) return true
  return LANGUAGE_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

function hasInlineCommandOpener(text: string | null): boolean {
  return INLINE_COMMAND_OPENERS.some((opener) => text?.includes(opener))
}

/**
 * Neutralizes rendered chat code and isolates inline command openers.
 * This prevents other plugins from executing examples in chat text.
 */
export function neutralizeChatCode(el: HTMLElement): void {
  if (!isInChatRenderContainer(el)) return

  let textRoot = el
  const codes: HTMLElement[] = []
  if (el.tagName.toUpperCase() === 'CODE') {
    codes.push(el)
  }
  for (const node of Array.from(el.querySelectorAll('code'))) {
    codes.push(node)
  }

  for (const code of codes) {
    if (!isInChatRenderContainer(code)) continue
    const parent = code.parentElement
    if (parent && parent.tagName.toUpperCase() === 'PRE') {
      let neutralized = false
      // Renderers (Bases) and highlighters rewrite a block's text after this pass, so a block that shows a command stays plain text.
      const showsCommand = hasInlineCommandOpener(code.textContent)
      for (const cls of Array.from(code.classList)) {
        if (!cls.toLowerCase().startsWith(LANGUAGE_PREFIX)) continue
        const lang = cls.slice(LANGUAGE_PREFIX.length).toLowerCase()
        if (lang === 'text') continue
        if (showsCommand || isInertCodeBlockLanguage(lang)) {
          code.classList.remove(cls)
          neutralized = true
        }
      }
      if (neutralized) {
        code.classList.add('language-text')
        parent.classList.add('verbex-inert-code-block')
      }
      for (const marker of MARKER_CLASSES) {
        code.classList.add(marker)
      }
      continue
    }

    const span = code.ownerDocument.createElement('span')
    span.className = 'verbex-inline-code'
    span.textContent = code.textContent
    code.replaceWith(span)
    if (code === el) textRoot = span
  }

  if (!hasInlineCommandOpener(textRoot.textContent)) return

  const doc = textRoot.ownerDocument
  const walker = doc.createTreeWalker(textRoot, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (!node.parentElement || !inertTokens.has(node.parentElement))
      nodes.push(node)
  }

  for (const node of nodes) {
    const value = node.data
    let offset = 0
    const fragment = doc.createDocumentFragment()
    while (offset < value.length) {
      let position = value.length
      let matched = ''
      for (const opener of INLINE_COMMAND_OPENERS) {
        const index = value.indexOf(opener, offset)
        if (index !== -1 && index < position) {
          position = index
          matched = opener
        }
      }
      if (!matched) break
      if (position > offset)
        fragment.appendChild(doc.createTextNode(value.slice(offset, position)))
      const span = doc.createElement('span')
      span.className = 'verbex-inert-token'
      inertTokens.add(span)
      span.textContent = matched
      fragment.appendChild(span)
      offset = position + matched.length
    }
    if (offset === 0) continue
    if (offset < value.length)
      fragment.appendChild(doc.createTextNode(value.slice(offset)))
    node.replaceWith(fragment)
  }
}
