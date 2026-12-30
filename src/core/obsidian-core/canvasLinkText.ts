import { codeBlocks } from '../tools/markdownLines'

const CODE_INDENT = /^(?: {4}| {0,3}\t)/

const LIST_ITEM = /^[\s>]*(?:[-*+]|\d{1,9}[.)])\s/

/** Lines of indented code. Under a list an indent can belong to an item, so nothing counts as code there. */
function indentedCode(lines: string[]): Set<number> {
  const code = new Set<number>()
  for (const [i, line] of lines.entries()) {
    if (LIST_ITEM.test(line)) break
    const goesOn = i === 0 || !lines[i - 1].trim() || code.has(i - 1)
    if (goesOn && line.trim() && CODE_INDENT.test(line)) code.add(i)
  }
  return code
}

function stripCodeLines(text: string): string {
  const lines = text.split(/\r?\n/)
  // Prepend a blank line so a leading `---` rule in a card is not treated as frontmatter.
  const blocks = codeBlocks(['', ...lines])
  const indented = indentedCode(lines)
  return lines
    .map((line, i) =>
      indented.has(i) || blocks.some((b) => i >= b.open - 1 && i <= b.close - 1)
        ? ''
        : line,
    )
    .join('\n')
}

function stripInlineCodeParagraph(paragraph: string): string {
  let out = ''
  let i = 0
  while (i < paragraph.length) {
    if (
      paragraph[i] === '\\' &&
      i + 1 < paragraph.length &&
      (paragraph[i + 1] === '`' || paragraph[i + 1] === '\\')
    ) {
      out += paragraph.slice(i, i + 2)
      i += 2
      continue
    }
    if (paragraph[i] !== '`') {
      out += paragraph[i]
      i += 1
      continue
    }
    let ticks = 0
    while (i + ticks < paragraph.length && paragraph[i + ticks] === '`') {
      ticks += 1
    }
    let close = -1
    let j = i + ticks
    while (j < paragraph.length) {
      if (paragraph[j] !== '`') {
        j += 1
        continue
      }
      let run = 0
      while (j + run < paragraph.length && paragraph[j + run] === '`') {
        run += 1
      }
      if (run === ticks) {
        close = j
        break
      }
      j += run
    }
    if (close >= 0) {
      out += ' '
      i = close + ticks
    } else {
      out += '`'.repeat(ticks)
      i += ticks
    }
  }
  return out
}

/** A card's text without code blocks and inline code: links there are not links. */
export function stripCode(text: string): string {
  return stripCodeLines(text)
    .split(/\n[ \t]*\n/)
    .map(stripInlineCodeParagraph)
    .join('\n\n')
}
