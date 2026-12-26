/** Where code blocks and properties lie, by line, for edits that work on whole lines. */
export type LineBlock = { open: number; close: number }

// A fence may stand behind a list mark or a quote mark.
const OPEN = /^((?:\s|>|[-*+]\s|\d{1,9}[.)]\s)*)(`{3,}|~{3,})(.*)$/
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/

/** The last line of the properties, or -1. */
export const propertiesEnd = (lines: string[]): number =>
  lines[0]?.replace(/^\uFEFF/, '').trimEnd() === '---'
    ? lines.findIndex((line, i) => i > 0 && /^(?:---|\.\.\.)\s*$/.test(line))
    : -1

/** How many quotes a line stands in. */
export const quotes = (line: string): number =>
  (/^[\s>]*/.exec(line)?.[0] ?? '').replace(/\s/g, '').length

/** A block in a quote or a list item ends with it, whether it is closed or not. */
function leaves(prefix: string, line: string): boolean {
  if (prefix.includes('>')) return quotes(line) < prefix.split('>').length - 1
  if (!prefix.trim() || !line.trim()) return false
  return line.length - line.trimStart().length < prefix.trimEnd().length
}

/** The code blocks from top to bottom. One that is never closed runs to the number of lines. */
export function codeBlocks(lines: string[]): LineBlock[] {
  const blocks: LineBlock[] = []
  const properties = propertiesEnd(lines)
  let mark = ''
  let prefix = ''
  lines.forEach((line, i) => {
    if (i <= properties) return
    if (mark && leaves(prefix, line)) {
      blocks[blocks.length - 1].close = i - 1
      mark = ''
    }
    if (mark) {
      const inQuote = prefix.includes('>')
      const rest = line.replace(inQuote ? /^[\s>]*/ : /^\s*/, '').trimEnd()
      if (rest.length < mark.length || rest.replaceAll(mark[0], '')) return
      blocks[blocks.length - 1].close = i
      mark = ''
      return
    }
    const found = OPEN.exec(line)
    if (!found || (found[2].startsWith('`') && found[3].includes('`'))) return
    ;[, prefix, mark] = found
    blocks.push({ open: i, close: lines.length })
  })
  return blocks
}

/** Whether text put before the line at this index falls inside code or the properties. */
export function insideBlock(lines: string[], index: number): boolean {
  return (
    (index > 0 && index <= propertiesEnd(lines)) ||
    blockAt(lines, index) !== undefined
  )
}

/** The code block that the place before the line at this index falls inside. */
export const blockAt = (
  lines: string[],
  index: number,
): LineBlock | undefined =>
  codeBlocks(lines).find(({ open, close }) => open < index && index <= close)

/** A line without its indent and the marks of the quotes it stands in. */
export const bare = (line = ''): string => line.replace(/^[\s>]*/, '')

/** Whether a line parts cells. The pipe before the alias of a link does not, nor one in code. */
const isRow = (line = ''): boolean =>
  line.replace(/\\.|\[\[[^\]]*\]\]|`[^`]*`/g, '').includes('|')

/** How many cells the parser sees: only a backslash keeps a pipe from parting them. */
const cells = (line = ''): number =>
  bare(line)
    .replace(/\\./g, 'x')
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|').length

/** The line of dashes under a table's header, also in a quote. A rule has no pipe. */
const isDelimiter = (line = ''): boolean =>
  isRow(line) && DELIMITER.test(bare(line))

// What a paragraph or a table ends at: nothing, a heading, a list item, a fence or a rule.
const NEXT_BLOCK =
  /^(?:$|#{1,6}(?:\s|$)|[-*+]\s|\d{1,9}[.)]\s|`{3}|~{3}|(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$)/
const ITEM = /^(?:[-*+]|\d{1,9}[.)])\s/
/** The line under a title of its own line, or a rule where there is no text above it. */
export const UNDERLINE = /^(?:(?: {0,3}>)+ ?)? {0,3}(?:=+|-+)\s*$/

/** Whether the line at `i` goes on with the paragraph or table that `index` is in. */
const goesOn = (lines: string[], index: number, i: number): boolean =>
  lines[i] !== undefined &&
  quotes(lines[i]) === quotes(lines[index]) &&
  !NEXT_BLOCK.test(bare(lines[i]))

/**
 * The table a line belongs to, from its header to its last row, with or without outer
 * pipes. A line without a pipe is a row of one cell as long as rows follow it.
 */
export function tableAt(lines: string[], index: number): LineBlock | undefined {
  if (lines[index] === undefined) return undefined
  let under = index
  while (goesOn(lines, index, under - 1)) under -= 1
  while (
    under <= index + 1 &&
    !(
      isDelimiter(lines[under]) &&
      bare(lines[under - 1]) &&
      cells(lines[under - 1]) === cells(lines[under])
    )
  )
    under += 1
  if (under > index + 1 || quotes(lines[under]) !== quotes(lines[index]))
    return undefined
  let close = under
  for (let i = under + 1; goesOn(lines, under, i); i += 1)
    if (isRow(lines[i]) || cells(lines[i]) > 1) close = i
  return index <= close ? { open: under - 1, close } : undefined
}

/** Whether these lines are rows for a table, and not a table of their own. */
export const areRows = (lines: string[]): boolean =>
  lines.every((line) => !bare(line) || (isRow(line) && !isDelimiter(line)))

/** The rows as the table has them: with its quote marks and indent, and no blank line between. */
export function asRowsOf(
  lines: string[],
  { open }: LineBlock,
  rows: string[],
): string[] {
  const lead = /^[\s>]*/.exec(lines[open + 1])?.[0] ?? ''
  return rows.filter((row) => bare(row)).map((row) => lead + bare(row))
}

/** The title, of one line or more, that the place before the line at this index parts from the line drawn under it. */
export function titleAt(lines: string[], index: number): LineBlock | undefined {
  const isText = (i: number) =>
    goesOn(lines, index, i) &&
    !UNDERLINE.test(lines[i]) &&
    !isDelimiter(lines[i])
  let [open, close] = [index, index]
  while (isText(open - 1)) open -= 1
  while (isText(close)) close += 1
  const above = lines[open - 1]
  // Under a list item or a table the text goes on with it, and the line is a rule.
  return open < index &&
    UNDERLINE.test(lines[close] ?? '') &&
    quotes(lines[close]) === quotes(lines[index]) &&
    !isDelimiter(above) &&
    !ITEM.test(bare(above))
    ? { open, close }
    : undefined
}

/** The columns that blanks take. A tab goes on to the next fourth column. */
const columns = (lead: string): number =>
  [...lead].reduce(
    (at, char) => (char === '\t' ? at + 4 - (at % 4) : at + 1),
    0,
  )

/** How far a line is indented within its quote. */
export const indentOf = (line: string): number => {
  const marks = /^(?:\s{0,3}> ?)*/.exec(line)?.[0] ?? ''
  const blanks = /^\s*/.exec(line.slice(marks.length))?.[0] ?? ''
  return columns(marks + blanks) - columns(marks)
}

/** Whether a line is text of a list item, further in than the mark of the item above it. */
export function inItem(lines: string[], index: number): boolean {
  let i = index - 1
  while (
    lines[i] !== undefined &&
    quotes(lines[i]) === quotes(lines[index]) &&
    (!bare(lines[i]) || indentOf(lines[i]) >= indentOf(lines[index]))
  )
    i -= 1
  return (
    lines[i] !== undefined &&
    quotes(lines[i]) === quotes(lines[index]) &&
    ITEM.test(bare(lines[i]))
  )
}

/**
 * The list item that text of this indent would cut in two before the line at this index:
 * lines further in than the mark, such as items under it, would follow the new text instead.
 */
export function itemAt(
  lines: string[],
  index: number,
  indent: number,
): LineBlock | undefined {
  const inside = (i: number) =>
    lines[i] !== undefined && quotes(lines[i]) === quotes(lines[index])
  let next = index
  while (inside(next) && !bare(lines[next])) next += 1
  if (!inside(next)) return undefined
  let open = -1
  let reach = indentOf(lines[next])
  for (let i = index - 1; reach > indent && inside(i); i -= 1) {
    if (!bare(lines[i]) || indentOf(lines[i]) >= reach) continue
    if (!ITEM.test(bare(lines[i]))) break
    reach = indentOf(lines[i])
    if (reach >= indent) open = i
  }
  if (open < 0) return undefined
  let close = next
  for (let i = next; inside(i); i += 1) {
    if (!bare(lines[i])) continue
    if (indentOf(lines[i]) <= indentOf(lines[open])) break
    close = i
  }
  return { open, close }
}
