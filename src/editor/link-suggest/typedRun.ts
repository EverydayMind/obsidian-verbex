import type { Text } from '@codemirror/state'

export type TypedWord = {
  from: number
  to: number
  text: string
}

export type TypedRun = {
  from: number
  to: number
  text: string
  words: TypedWord[]
}

export const MAX_RUN_WORDS = 4
export const MAX_RUN_CHARS = 40

const CJK_SCRIPT_RE =
  /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const WORD_CORE_RE = /[\p{L}\p{N}]/u
const INTERNAL_JOINER_RE = /^[-/]$/
const TRAILING_PUNCT_RE = /^[.,!?;:·…、。]$/
const HORIZONTAL_SPACE_RE = /^[ \t]$/
const NUMBER_OR_DATE_TOKEN_RE =
  /^(?:\d+(?:[-/.:]\d+)*(?:년|월|일|시|분|초|분기|주차|요일)?|q[1-4])$/i

export function hasCjkChar(text: string): boolean {
  return CJK_SCRIPT_RE.test(text)
}

export function isTableRowLine(lineText: string): boolean {
  let i = 0
  while (i < lineText.length) {
    if (lineText[i] === '\\') {
      i += 2
      continue
    }
    if (lineText[i] === '[' && lineText[i + 1] === '[') {
      const close = lineText.indexOf(']]', i + 2)
      if (close >= 0) {
        i = close + 2
        continue
      }
    }
    if (lineText[i] === '`') {
      let ticks = 0
      while (i + ticks < lineText.length && lineText[i + ticks] === '`') {
        ticks += 1
      }
      let closeEnd = -1
      let j = i + ticks
      while (j < lineText.length) {
        if (lineText[j] === '`') {
          let run = 0
          while (j + run < lineText.length && lineText[j + run] === '`') {
            run += 1
          }
          if (run === ticks) {
            closeEnd = j + run
            break
          }
          j += run
        } else {
          j += 1
        }
      }
      i = closeEnd >= 0 ? closeEnd : i + ticks
      continue
    }
    if (lineText[i] === '|') {
      return true
    }
    i += 1
  }
  return false
}

/**
 * Compute the offset inside `lineText` right after Markdown block-line prefixes
 * (leading spaces, blockquotes `>`, headings `# `, lists `- ` / `1. `, checkboxes `- [x] `).
 */
function findLinePrefixEnd(lineText: string): number {
  let pos = 0
  const len = lineText.length

  const skipSpaces = () => {
    while (pos < len && HORIZONTAL_SPACE_RE.test(lineText[pos])) pos += 1
  }

  skipSpaces()

  while (pos < len && lineText[pos] === '>') {
    pos += 1
    skipSpaces()
  }

  const rest = lineText.slice(pos)
  const headingMatch = /^#{1,6}[ \t]+/.exec(rest)
  if (headingMatch) {
    pos += headingMatch[0].length
    return pos
  }

  const listMatch = /^(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX-]\][ \t]+)?/.exec(rest)
  if (listMatch) {
    pos += listMatch[0].length
  }

  return pos
}

function isWordCoreAt(text: string, index: number): boolean {
  if (index < 0 || index >= text.length) return false
  return WORD_CORE_RE.test(text[index])
}

function isWordCharAt(text: string, index: number, minStart: number): boolean {
  if (index < minStart || index >= text.length) return false
  const ch = text[index]
  if (WORD_CORE_RE.test(ch)) return true
  if (
    INTERNAL_JOINER_RE.test(ch) &&
    index > minStart &&
    isWordCoreAt(text, index - 1) &&
    isWordCoreAt(text, index + 1)
  ) {
    return true
  }
  return false
}

function isOnlyNumbersOrDates(words: readonly TypedWord[]): boolean {
  return (
    words.length > 0 &&
    words.every((word) => NUMBER_OR_DATE_TOKEN_RE.test(word.text))
  )
}

/**
 * Extract up to 4 words (<= 40 chars) immediately before the cursor,
 * optionally allowing one trailing space or sentence punctuation char
 * (which is kept outside the returned range).
 */
export function findTypedRun(doc: Text, cursor: number): TypedRun | null {
  if (cursor < 0 || cursor > doc.length) return null

  const line = doc.lineAt(cursor)
  if (isTableRowLine(line.text)) return null

  const before = line.text.slice(0, cursor - line.from)
  const minStart = findLinePrefixEnd(before)
  let end = before.length

  if (end <= minStart) return null

  // Allow at most one trailing space or one trailing sentence punctuation char
  // while keeping that separator outside the replacement span.
  const lastChar = before[end - 1]
  if (HORIZONTAL_SPACE_RE.test(lastChar) || TRAILING_PUNCT_RE.test(lastChar)) {
    end -= 1
  }

  if (end <= minStart || !isWordCoreAt(before, end - 1)) return null

  const words: TypedWord[] = []
  let pos = end

  while (words.length < MAX_RUN_WORDS && pos > minStart) {
    if (!isWordCoreAt(before, pos - 1)) break

    const wordEnd = pos
    let wordStart = pos
    while (
      wordStart > minStart &&
      isWordCharAt(before, wordStart - 1, minStart)
    ) {
      wordStart -= 1
    }
    if (wordStart === wordEnd) break

    if (end - wordStart > MAX_RUN_CHARS) {
      if (words.length === 0) return null
      break
    }

    words.unshift({
      from: line.from + wordStart,
      to: line.from + wordEnd,
      text: before.slice(wordStart, wordEnd),
    })

    pos = wordStart
    if (pos <= minStart) break

    if (!HORIZONTAL_SPACE_RE.test(before[pos - 1])) break
    while (pos > minStart && HORIZONTAL_SPACE_RE.test(before[pos - 1])) {
      pos -= 1
    }
  }

  if (words.length === 0) return null

  const from = words[0].from
  const to = words[words.length - 1].to
  const text = doc.sliceString(from, to)
  if (text.length > MAX_RUN_CHARS) return null

  const compact = text.replace(/\s+/g, '')
  const charCount = Array.from(compact).length
  const minChars = hasCjkChar(compact) ? 2 : 3
  if (charCount < minChars) return null

  if (isOnlyNumbersOrDates(words)) return null

  return { from, to, text, words }
}
