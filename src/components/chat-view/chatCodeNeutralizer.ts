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
const LANGUAGE_PREFIX = 'language-'

const chatRenderContainers = new WeakSet<HTMLElement>()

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

/**
 * Neutralizes rendered chat Markdown DOM before other plugins' post-processors
 * inspect it, preventing live inline widgets (e.g. Meta Bind fields) and
 * code-executing fenced blocks inside registered chat render containers.
 */
export function neutralizeChatCode(el: HTMLElement): void {
  if (!isInChatRenderContainer(el)) return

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
      for (const cls of Array.from(code.classList)) {
        if (!cls.toLowerCase().startsWith(LANGUAGE_PREFIX)) continue
        const lang = cls.slice(LANGUAGE_PREFIX.length).toLowerCase()
        if (isInertCodeBlockLanguage(lang)) {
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
  }
}
