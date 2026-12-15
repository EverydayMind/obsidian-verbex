/** English words have implicit boundaries. Otherwise, outer whitespace marks a non-letter boundary on that side. */
export function matchesRequestKeyword(
  text: string,
  rawKeyword: string,
): boolean {
  const keyword = rawKeyword.trim().toLowerCase()
  if (!keyword) return false
  const literal = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!/^[a-z][a-z0-9 _-]*[a-z0-9]$|^[a-z]$/i.test(keyword)) {
    const left = /^\s/.test(rawKeyword) ? '(?<!\\p{L})' : ''
    const right = /\s$/.test(rawKeyword) ? '(?!\\p{L})' : ''
    const body = literal.replace(/\s+/g, '\\s+')
    return new RegExp(left + body + right, 'iu').test(text)
  }
  const escaped = literal.replace(/[ -]+/g, '[ -]+')
  const plural = /[^aeiou]y$/.test(escaped)
    ? `${escaped.slice(0, -1)}ies`
    : `${escaped}(?:s|es)?`
  return new RegExp(`\\b(?:${escaped}|${plural})\\b`, 'i').test(text)
}
