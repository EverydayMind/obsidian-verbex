import type { Text } from '@codemirror/state'

import { isTableRowLine } from './typedRun'

export const MAX_AUTO_PROSE_LINES = 10_000

export type ProseNonMatchReason =
  | 'document_too_large'
  | 'multiline_selection'
  | 'frontmatter'
  | 'code_fence'
  | 'math_block'
  | 'comment'
  | 'table_row'
  | 'inline_code'
  | 'inline_math'
  | 'unbalanced_delimiter'
  | 'escape'
  | 'html_or_autolink'
  | 'tag'
  | 'embed'
  | 'url'

export type ProseContextResult =
  | { isProse: true }
  | { isProse: false; reason: ProseNonMatchReason }

type FenceState = {
  char: '`' | '~'
  length: number
  quoteDepth: number
}

type BlockState = {
  frontmatter: boolean
  fence: FenceState | null
  mathBlock: boolean
  obsidianComment: boolean
  htmlComment: boolean
}

const INITIAL_BLOCK_STATE: BlockState = {
  frontmatter: false,
  fence: null,
  mathBlock: false,
  obsidianComment: false,
  htmlComment: false,
}

type DocBlockCache = {
  /** Index `n` stores the block state AFTER line `n` (1-based). Index 0 is INITIAL_BLOCK_STATE. */
  afterLine: BlockState[]
}

const blockCacheByDoc = new WeakMap<Text, DocBlockCache>()

function stripBlockquotes(lineText: string): {
  quoteDepth: number
  rest: string
} {
  let pos = 0
  let quoteDepth = 0
  while (pos < lineText.length) {
    while (
      pos < lineText.length &&
      (lineText[pos] === ' ' || lineText[pos] === '\t')
    ) {
      pos += 1
    }
    if (lineText[pos] === '>') {
      quoteDepth += 1
      pos += 1
    } else {
      break
    }
  }
  return { quoteDepth, rest: lineText.slice(pos) }
}

function parseOpeningFence(
  lineText: string,
): { char: '`' | '~'; length: number; quoteDepth: number } | null {
  const { quoteDepth, rest } = stripBlockquotes(lineText)
  const afterList = rest.replace(
    /^(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX-]\][ \t]+)?/,
    '',
  )
  const tickMatch = /^(`{3,})([^`]*)$/.exec(afterList)
  if (tickMatch) {
    return { char: '`', length: tickMatch[1].length, quoteDepth }
  }
  const tildeMatch = /^(~{3,})/.exec(afterList)
  if (tildeMatch) {
    return { char: '~', length: tildeMatch[1].length, quoteDepth }
  }
  return null
}

function isClosingFence(lineText: string, fence: FenceState): boolean {
  const { quoteDepth, rest } = stripBlockquotes(lineText)
  if (quoteDepth < fence.quoteDepth) return true
  const pattern =
    fence.char === '`'
      ? new RegExp(`^\`{${fence.length},}[ \\t]*$`)
      : new RegExp(`^~{${fence.length},}[ \\t]*$`)
  return pattern.test(rest)
}

function countUnescapedSequence(text: string, seq: string): number {
  let count = 0
  let i = 0
  while (i <= text.length - seq.length) {
    if (text[i] === '\\') {
      i += 2
      continue
    }
    if (text.startsWith(seq, i)) {
      count += 1
      i += seq.length
      continue
    }
    i += 1
  }
  return count
}

function updateHtmlCommentState(text: string, inComment: boolean): boolean {
  let state = inComment
  let i = 0
  while (i < text.length) {
    if (!state) {
      const open = text.indexOf('<!--', i)
      if (open < 0) break
      state = true
      i = open + 4
    } else {
      const close = text.indexOf('-->', i)
      if (close < 0) break
      state = false
      i = close + 3
    }
  }
  return state
}

function stripClosedInlineCodeAndHtmlComments(lineText: string): string {
  let out = ''
  let i = 0
  while (i < lineText.length) {
    if (lineText[i] === '\\' && i + 1 < lineText.length) {
      out += lineText.slice(i, i + 2)
      i += 2
      continue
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
      if (closeEnd >= 0) {
        out += ' '
        i = closeEnd
        continue
      }
      out += lineText.slice(i, i + ticks)
      i += ticks
      continue
    }
    if (lineText.startsWith('<!--', i)) {
      const close = lineText.indexOf('-->', i + 4)
      if (close >= 0) {
        out += ' '
        i = close + 3
        continue
      }
    }
    out += lineText[i]
    i += 1
  }
  return out
}

function advanceBlockState(
  prev: BlockState,
  lineNumber: number,
  lineText: string,
): BlockState {
  if (lineNumber === 1 && /^---[ \t]*$/.test(lineText)) {
    return { ...INITIAL_BLOCK_STATE, frontmatter: true }
  }

  if (prev.frontmatter) {
    if (/^(?:---|\.\.\.)[ \t]*$/.test(lineText)) {
      return INITIAL_BLOCK_STATE
    }
    return prev
  }

  if (prev.fence !== null) {
    const { quoteDepth } = stripBlockquotes(lineText)
    if (quoteDepth < prev.fence.quoteDepth) {
      // Leaving the blockquote closes the fenced block; re-evaluate this line outside it.
      return advanceBlockState({ ...prev, fence: null }, lineNumber, lineText)
    }
    if (isClosingFence(lineText, prev.fence)) {
      return { ...prev, fence: null }
    }
    return prev
  }

  if (prev.htmlComment) {
    const htmlComment = updateHtmlCommentState(lineText, true)
    return htmlComment === prev.htmlComment ? prev : { ...prev, htmlComment }
  }

  if (prev.obsidianComment) {
    const toggle = countUnescapedSequence(lineText, '%%') % 2 === 1
    return toggle ? { ...prev, obsidianComment: false } : prev
  }

  if (prev.mathBlock) {
    const toggle = countUnescapedSequence(lineText, '$$') % 2 === 1
    return toggle ? { ...prev, mathBlock: false } : prev
  }

  const openingFence = parseOpeningFence(lineText)
  if (openingFence) {
    return { ...prev, fence: openingFence }
  }

  const stripped = stripClosedInlineCodeAndHtmlComments(lineText)
  const unclosedHtmlIndex = stripped.indexOf('<!--')
  const delimSource =
    unclosedHtmlIndex >= 0 ? stripped.slice(0, unclosedHtmlIndex) : stripped

  const mathToggle = countUnescapedSequence(delimSource, '$$') % 2 === 1
  if (mathToggle) {
    return { ...prev, mathBlock: true }
  }

  const obsidianToggle = countUnescapedSequence(delimSource, '%%') % 2 === 1
  if (obsidianToggle) {
    return { ...prev, obsidianComment: true }
  }

  const htmlComment = updateHtmlCommentState(stripped, false)
  if (htmlComment) {
    return { ...prev, htmlComment: true }
  }

  return prev
}

export function carryProseBlockCache(
  oldDoc: Text,
  newDoc: Text,
  firstChangedLine: number,
): void {
  if (oldDoc === newDoc) return
  if (blockCacheByDoc.has(newDoc)) return
  const oldCache = blockCacheByDoc.get(oldDoc)
  if (!oldCache) return
  const keepLine = Math.max(
    0,
    Math.min(
      Math.floor(firstChangedLine) - 1,
      oldCache.afterLine.length - 1,
      newDoc.lines,
    ),
  )
  blockCacheByDoc.set(newDoc, {
    afterLine: oldCache.afterLine.slice(0, keepLine + 1),
  })
}

function getBlockStateBeforeLine(doc: Text, lineNumber: number): BlockState {
  let cache = blockCacheByDoc.get(doc)
  if (!cache) {
    cache = { afterLine: [INITIAL_BLOCK_STATE] }
    blockCacheByDoc.set(doc, cache)
  }

  const targetPrevLine = lineNumber - 1
  if (targetPrevLine < cache.afterLine.length) {
    return cache.afterLine[targetPrevLine]
  }

  let current = cache.afterLine[cache.afterLine.length - 1]
  for (let n = cache.afterLine.length; n <= targetPrevLine; n += 1) {
    const text = doc.line(n).text
    current = advanceBlockState(current, n, text)
    cache.afterLine.push(current)
  }
  return current
}

function blockStateReason(state: BlockState): ProseNonMatchReason | null {
  if (state.frontmatter) return 'frontmatter'
  if (state.fence !== null) return 'code_fence'
  if (state.mathBlock) return 'math_block'
  if (state.obsidianComment || state.htmlComment) return 'comment'
  return null
}

function hasUnbalancedDelimiters(before: string): boolean {
  let wikiDepth = 0
  let bracketDepth = 0
  let parenDepth = 0
  let i = 0
  while (i < before.length) {
    const ch = before[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '[' && before[i + 1] === '[') {
      wikiDepth += 1
      i += 2
      continue
    }
    if (ch === ']' && before[i + 1] === ']') {
      wikiDepth -= 1
      if (wikiDepth < 0) return true
      i += 2
      continue
    }
    if (ch === '[') {
      bracketDepth += 1
    } else if (ch === ']') {
      bracketDepth -= 1
      if (bracketDepth < 0) return true
    } else if (ch === '(') {
      parenDepth += 1
    } else if (ch === ')') {
      parenDepth -= 1
      if (parenDepth < 0) return true
    }
    i += 1
  }
  return wikiDepth !== 0 || bracketDepth !== 0 || parenDepth !== 0
}

function hasUnclosedHtmlTag(before: string): boolean {
  let open = false
  for (let i = 0; i < before.length; i += 1) {
    if (before[i] === '\\') {
      i += 1
      continue
    }
    if (before[i] === '<') open = true
    else if (before[i] === '>') open = false
  }
  return open
}

function hasUrl(text: string): boolean {
  return text.includes('://') || /(?:^|[\s(<[])www\./i.test(text)
}

function hasInlineTag(text: string): boolean {
  const tokens = text.split(/\s+/).filter(Boolean)
  return tokens.some((token) => /^#[^\s#]+/.test(token))
}

function expandSpanStart(lineText: string, localFrom: number): number {
  let start = Math.max(0, Math.min(localFrom, lineText.length))
  while (start > 0 && !/\s/.test(lineText[start - 1])) {
    start -= 1
  }
  return start
}

function checkInlineBeforeCursor(
  lineText: string,
  lineNumber: number,
  cursorInLine: number,
  runStartInLine: number,
): ProseContextResult {
  if (lineNumber === 1 && /^---[ \t]*$/.test(lineText)) {
    return { isProse: false, reason: 'frontmatter' }
  }
  if (isTableRowLine(lineText)) {
    return { isProse: false, reason: 'table_row' }
  }
  if (parseOpeningFence(lineText)) {
    return { isProse: false, reason: 'code_fence' }
  }

  const before = lineText.slice(0, cursorInLine)

  if (before.includes('`')) {
    return { isProse: false, reason: 'inline_code' }
  }
  const beforeClean = stripClosedInlineCodeAndHtmlComments(before)
  if (countUnescapedSequence(beforeClean, '$$') % 2 === 1) {
    return { isProse: false, reason: 'math_block' }
  }
  if (countUnescapedSequence(beforeClean, '%%') % 2 === 1) {
    return { isProse: false, reason: 'comment' }
  }
  if (updateHtmlCommentState(beforeClean, false)) {
    return { isProse: false, reason: 'comment' }
  }
  if (countUnescapedSequence(beforeClean, '$') % 2 === 1) {
    return { isProse: false, reason: 'inline_math' }
  }
  if (
    before.includes('![[') &&
    !before.slice(before.lastIndexOf('![[')).includes(']]')
  ) {
    return { isProse: false, reason: 'embed' }
  }
  if (hasUnbalancedDelimiters(before)) {
    return { isProse: false, reason: 'unbalanced_delimiter' }
  }
  if (hasUnclosedHtmlTag(before)) {
    return { isProse: false, reason: 'html_or_autolink' }
  }

  const expandedStart = expandSpanStart(lineText, runStartInLine)
  const touching = lineText.slice(expandedStart, cursorInLine)
  if (touching.includes('\\')) {
    return { isProse: false, reason: 'escape' }
  }
  if (touching.includes('<')) {
    return { isProse: false, reason: 'html_or_autolink' }
  }
  if (touching.includes('![[')) {
    return { isProse: false, reason: 'embed' }
  }
  if (hasUrl(touching)) {
    return { isProse: false, reason: 'url' }
  }
  if (hasInlineTag(touching)) {
    return { isProse: false, reason: 'tag' }
  }

  return { isProse: true }
}

export function checkProseContext(
  doc: Text,
  cursor: number,
  options: {
    runFrom?: number
    runTo?: number
    mode?: 'auto' | 'command'
  } = {},
): ProseContextResult {
  const mode = options.mode ?? 'auto'
  if (mode === 'auto' && doc.lines > MAX_AUTO_PROSE_LINES) {
    return { isProse: false, reason: 'document_too_large' }
  }
  if (cursor < 0 || cursor > doc.length) {
    return { isProse: false, reason: 'unbalanced_delimiter' }
  }

  const line = doc.lineAt(cursor)
  let blockBefore = getBlockStateBeforeLine(doc, line.number)
  if (
    blockBefore.fence !== null &&
    stripBlockquotes(line.text).quoteDepth < blockBefore.fence.quoteDepth
  ) {
    blockBefore = { ...blockBefore, fence: null }
  }
  const blockReason = blockStateReason(blockBefore)
  if (blockReason) {
    return { isProse: false, reason: blockReason }
  }

  const cursorInLine = cursor - line.from
  const runStartInLine =
    options.runFrom !== undefined
      ? Math.max(0, options.runFrom - line.from)
      : cursorInLine

  return checkInlineBeforeCursor(
    line.text,
    line.number,
    cursorInLine,
    runStartInLine,
  )
}

export function checkSelectionProseContext(
  doc: Text,
  from: number,
  to: number,
  options: { mode?: 'auto' | 'command' } = {},
): ProseContextResult {
  if (from < 0 || to > doc.length || from >= to) {
    return { isProse: false, reason: 'unbalanced_delimiter' }
  }
  const startLine = doc.lineAt(from)
  const endLine = doc.lineAt(to)
  if (startLine.number !== endLine.number) {
    return { isProse: false, reason: 'multiline_selection' }
  }

  const atStart = checkProseContext(doc, from, {
    runFrom: from,
    runTo: to,
    mode: options.mode ?? 'command',
  })
  if (!atStart.isProse) return atStart

  const atEnd = checkProseContext(doc, to, {
    runFrom: from,
    runTo: to,
    mode: options.mode ?? 'command',
  })
  if (!atEnd.isProse) return atEnd

  const selected = doc.sliceString(from, to)
  if (selected.includes('`')) return { isProse: false, reason: 'inline_code' }
  if (selected.includes('$')) return { isProse: false, reason: 'inline_math' }
  if (selected.includes('![[')) return { isProse: false, reason: 'embed' }
  if (selected.includes('[[') || selected.includes(']]')) {
    return { isProse: false, reason: 'unbalanced_delimiter' }
  }
  if (
    selected.includes('%%') ||
    selected.includes('<!--') ||
    selected.includes('-->')
  ) {
    return { isProse: false, reason: 'comment' }
  }
  if (selected.includes('<')) {
    return { isProse: false, reason: 'html_or_autolink' }
  }
  if (selected.includes('\\')) return { isProse: false, reason: 'escape' }
  if (hasUrl(selected)) return { isProse: false, reason: 'url' }
  if (hasInlineTag(selected)) return { isProse: false, reason: 'tag' }

  return { isProse: true }
}

/** Exposed for unit tests to verify cache hits for the same Text revision. */
export function getCachedProseLineCount(doc: Text): number {
  return blockCacheByDoc.get(doc)?.afterLine.length ?? 0
}
