/**
 * Puts text above or below the lines that hold an anchor and leaves those lines as they are.
 * List items, table rows and quotes join their neighbours of the same kind; other
 * Markdown blocks stand apart by one blank line. YAML and code stay tight.
 */
import {
  UNDERLINE,
  areRows,
  asRowsOf,
  bare,
  inItem,
  indentOf,
  insideBlock,
  propertiesEnd,
  quotes,
  tableAt,
  titleAt,
} from './markdownLines'

export type InsertSide = 'above' | 'below'
/** Lines counted from 0, both ends included. */
export type LineSpan = { from: number; to: number }

const KINDS = [/^(?:[-*+]|\d+[.)])\s/, /^\|/]
const kindOf = (line: string): number =>
  KINDS.findIndex((kind) => kind.test(bare(line)))
const opensCallout = (line: string): boolean => /^[\s>]*>\s*\[!/.test(line)

/** Whether the line `lower[top]` can stand right under `upper[end]` without the two becoming one block. */
function fitUnder(
  upper: string[],
  end: number,
  lower: string[],
  top: number,
): boolean {
  const [above, below] = [upper[end], lower[top]]
  const [over, under] = [quotes(above), quotes(below)]
  // A quote in a quote begins by itself.
  if (over && under > over) return true
  if (over !== under || opensCallout(below)) return false
  const kind = kindOf(below)
  // Text over a line that is drawn under it becomes a title.
  const titled = UNDERLINE.test(below) || titleAt(lower, top + 1)?.open === top
  if (opensCallout(above)) return !titled
  if (kind === 0 && inItem(upper, end) && indentOf(above) > indentOf(below))
    return true
  if (kind !== kindOf(above)) return false
  // Lines of one quote stay together, but text under a list item would go on with it.
  return (
    kind >= 0 || (under > 0 && indentOf(above) <= indentOf(below) && !titled)
  )
}

const marksOf = (line = ''): string => /^[\s>]*>/.exec(line)?.[0] ?? ''

/** The marks of the quotes that go on from one line to the next, or ''. A callout begins a quote. */
function marksBetween(above?: string, below?: string): string {
  const under = marksOf(below)
  const [marks] = [
    marksOf(above),
    opensCallout(below ?? '') ? under.slice(0, -1).trimEnd() : under,
  ].sort((a, b) => quotes(a) - quotes(b))
  return marks
}

const lines = (text: string): string[] => text.split(/\r?\n/)
const trimBlank = (list: string[]): string[] => {
  let [first, last] = [0, list.length]
  while (first < last && !list[first].trim()) first += 1
  while (last > first && !list[last - 1].trim()) last -= 1
  return list.slice(first, last)
}

/** The lines of the anchor: its only occurrence, or the only one that is whole lines. */
export function anchorLines(
  text: string,
  anchor: string,
): LineSpan | undefined {
  const wanted = anchor.replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd()
  if (!wanted) return undefined
  const height = lines(wanted).length - 1
  const found: (LineSpan & { whole: boolean })[] = []
  let from = 0
  let counted = 0
  for (
    let i = text.indexOf(wanted);
    i !== -1;
    i = text.indexOf(wanted, i + 1)
  ) {
    for (; counted < i; counted += 1) if (text[counted] === '\n') from += 1
    const whole =
      (i === 0 || text[i - 1] === '\n') &&
      /^[ \t]*(?:\r?\n|$)/.test(text.slice(i + wanted.length))
    found.push({ from, to: from + height, whole })
  }
  if (found.length <= 1) return found[0]
  const whole = found.filter((span) => span.whole)
  return whole.length === 1 ? whole[0] : undefined
}

/** The new lines without a copy of the kept ones, which are often repeated at one end. */
export function withoutKept(added: string[], kept: string[]): string[] {
  const own = trimBlank(added)
  const same = trimBlank(kept)
  const matches = (at: number) =>
    at >= 0 &&
    same.every((line, i) => own[at + i]?.trimEnd() === line.trimEnd())
  if (matches(own.length - same.length))
    return trimBlank(own.slice(0, own.length - same.length))
  return matches(0) ? trimBlank(own.slice(same.length)) : own
}

/**
 * The new file text, or undefined when nothing but the kept lines was given.
 * With `at` the text goes before that line, and the kept lines were taken off already.
 */
export function insertBeside(
  text: string,
  { from, to }: LineSpan,
  added: string,
  side: InsertSide,
  options: { tight?: boolean; at?: number } = {},
): string | undefined {
  const raw = text.split('\n')
  const plain = raw.map((line) => line.replace(/\r$/, ''))
  let own =
    options.at === undefined
      ? withoutKept(lines(added), plain.slice(from, to + 1))
      : trimBlank(lines(added))
  if (!own.length) return undefined

  const at = options.at ?? (side === 'above' ? from : to + 1)
  // Rows join a table; a table of its own next to it would melt into it.
  const rows = areRows(own)
  const tight = options.tight === true || insideBlock(plain, at)
  const table =
    rows && !tight ? (tableAt(plain, at - 1) ?? tableAt(plain, at)) : undefined
  // Text put in the middle of a quote is part of it; without the marks it would cut the quote in two.
  const marks = options.tight ? '' : marksBetween(plain[at - 1], plain[at])
  if (table) own = asRowsOf(plain, table, own)
  else if (marks && !own.some((line) => quotes(line)))
    own = own.map((line) => `${marks} ${line}`.trimEnd())
  const gap = (
    beside: number,
    ...pair: [upper: string[], end: number, lower: string[], top: number]
  ) =>
    tight ||
    !bare(plain[beside]) ||
    beside === propertiesEnd(plain) ||
    (tableAt(plain, beside) ? rows : fitUnder(...pair))
      ? []
      : [marksBetween(pair[0][pair[1]], pair[2][pair[3]])]
  const put = [
    ...gap(at - 1, plain, at - 1, own, 0),
    ...own,
    ...gap(at, own, own.length - 1, plain, at),
  ]
  const mark = (raw[from + 1] === undefined ? raw[from - 1] : raw[from]) ?? ''
  const end = mark.endsWith('\r') ? '\r' : ''
  const out = [
    ...raw.slice(0, at),
    ...put.map((line) => line + end),
    ...raw.slice(at),
  ]
  if (at === raw.length) {
    out[at - 1] += end
    out[out.length - 1] = put[put.length - 1]
  }
  return out.join('\n')
}
