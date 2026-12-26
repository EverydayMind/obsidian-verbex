/**
 * insert_in_note: the place is named by a line of the note that stays as it is.
 * A heading may be given without its marks, and any line by its beginning, as
 * long as only one line is meant.
 */
import { anchorLines, insertBeside, withoutKept } from './insertBeside'
import type { InsertSide, LineSpan } from './insertBeside'
import {
  areRows,
  bare,
  blockAt,
  indentOf,
  itemAt,
  propertiesEnd,
  tableAt,
  titleAt,
} from './markdownLines'
import { oldStringMismatch } from './oldStringMismatch'

type Inserted = { after: string; span: LineSpan } | { error: string }

const NAMES: [string, InsertSide][] = [
  ['before', 'above'],
  ['above', 'above'],
  ['below', 'below'],
  ['after', 'below'],
]
const HEADING = /^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/

/** The heading whose text this is, when there is just one. */
function headingLine(lines: string[], wanted: string): LineSpan | undefined {
  const name = (HEADING.exec(wanted)?.[1] ?? wanted).trim()
  const at = lines.flatMap((line, i) =>
    HEADING.exec(line)?.[1].trim() === name && !blockAt(lines, i) ? [i] : [],
  )
  return name && at.length === 1 ? { from: at[0], to: at[0] } : undefined
}

/** Says where the text begins, so that the next call can name a line of it. */
function inProperties(lines: string[], body: number): string {
  const first = lines.findIndex((line, i) => i >= body && line.trim())
  const start =
    first < 0
      ? 'There is no text yet.'
      : `The text begins at line ${first + 1}: "${lines[first].trim().slice(0, 80)}".`
  return `that line is in the properties at lines 1 to ${body}, and this tool adds to the text under them. ${start} Name a line of the text; a property is changed with update_frontmatter.`
}

/** Only the text under the properties can hold the place; `body` is its first line. */
function place(
  text: string,
  wanted: string,
  side: InsertSide,
  body: number,
): (LineSpan & { side?: InsertSide }) | string {
  const plain = text.replace(/\r\n/g, '\n')
  const anchor = wanted.replace(/\r\n/g, '\n')
  const lines = plain.split('\n')
  const single = wanted.trim()
  const where = (fits: (line: string) => boolean) => {
    const all = lines.flatMap((line, i) => (fits(line) ? [i] : []))
    const own = all.filter((i) => i >= body)
    return { own, only: all.length > own.length && !own.length }
  }
  const { own: same, only } = where((line) => line.trim() === single)
  // The marks around the properties stand for the top of the note, which is under them.
  if (body && single === '---') {
    if (only) return { from: body - 1, to: body - 1, side: 'below' }
    same.unshift(0, body - 1)
  }
  if (same.length === 1) return { from: same[0], to: same[0] }
  const span =
    (same.length ? undefined : headingLine(lines, single)) ??
    anchorLines(plain, anchor)
  if (span) return span.from < body ? inProperties(lines, body) : span
  if (only) return inProperties(lines, body)
  const at = same.length ? same : where((line) => line.includes(single)).own
  return at.length
    ? `that line is at ${at
        .slice(0, 8)
        .map((i) => i + 1)
        .join(
          ', ',
        )}${at.length > 8 ? ', …' : ''}. Copy it together with the line ${side === 'above' ? 'after' : 'before'} it, so that it names one place.`
    : `that line is not in the file. Copy a line of the note as it stands.${oldStringMismatch(plain, anchor)}`
}

/**
 * The place itself, or why nothing fits there. A title with the line under it, the two
 * lines a table begins with and an item with what is under it stay together: the place
 * moves to their edge.
 */
function fit(
  lines: string[],
  { from, to }: LineSpan,
  side: InsertSide,
  own: string[],
): number | string {
  let at = side === 'above' ? from : to + 1
  if (blockAt(lines, at)) return at
  const table = tableAt(lines, at)
  if (table && (at > table.open || areRows(own))) {
    if (areRows(own) && at > table.open) return Math.max(at, table.open + 2)
    const which = `the table at lines ${table.open + 1} to ${table.close + 1}`
    return at > table.open
      ? `the place is inside ${which}. Only rows fit there; for other text name the line above the table or its last row.`
      : `the place is above the header of ${which}. Name the row that the new row goes before or below.`
  }
  if (areRows(own) && tableAt(lines, at - 1)) return at
  for (const part of [
    () => titleAt(lines, at),
    () => itemAt(lines, at, indentOf(own[0])),
  ]) {
    const whole = part()
    if (whole) at = side === 'above' ? whole.open : whole.close + 1
  }
  return at
}

export function insertInNote(
  text: string,
  args: Record<string, unknown>,
  options: { tight?: boolean } = {},
): Inserted {
  // A byte order mark belongs to the file, not to its first line or to a copy of that line.
  if (text.startsWith('\uFEFF')) {
    const own = Object.fromEntries(
      Object.entries(args).map(([name, value]) => [
        name,
        typeof value === 'string' ? value.replace(/^\uFEFF/, '') : value,
      ]),
    )
    const done = insertInNote(text.slice(1), own, options)
    return 'error' in done ? done : { ...done, after: `\uFEFF${done.after}` }
  }
  const added = args.text
  if (typeof added !== 'string' || !added.trim())
    return { error: 'text must hold the new text.' }
  const given = NAMES.flatMap(([name, side]) => {
    const line = args[name]
    return typeof line === 'string' && line.trim() ? [{ name, side, line }] : []
  })
  if (!given.length)
    return {
      error:
        'give before or below: a line of the note, such as a heading, copied as it stands.',
    }

  const lines = text.split(/\r?\n/)
  const body = options.tight ? 0 : propertiesEnd(lines) + 1
  const found: { name: string; span: LineSpan; side: InsertSide }[] = []
  for (const { name, side: asked, line } of given) {
    const where = place(text, line, asked, body)
    if (typeof where === 'string') return { error: `${name}: ${where}` }
    const { side = asked, ...span } = where
    found.push({ name, span, side })
  }
  // The lines that name the place stay, so a copy of them in the new text goes.
  const own = found.reduce(
    (rest, { span }) => withoutKept(rest, lines.slice(span.from, span.to + 1)),
    added.split(/\r?\n/),
  )
  if (!own.length)
    return {
      error:
        'text holds only the line that names the place, which stays anyway. Give the new text.',
    }
  const places: number[] = []
  for (const { name, span, side } of found) {
    const at = options.tight
      ? side === 'above'
        ? span.from
        : span.to + 1
      : fit(lines, span, side, own)
    if (typeof at === 'string') return { error: `${name}: ${at}` }
    places.push(at)
  }
  // Both lines around one place name it twice; blank lines between them do not matter.
  const [at] = places
  if (
    lines
      .slice(Math.min(...places), Math.max(...places))
      .some((line) => line.trim())
  )
    return {
      error: 'before and below name two different places. Give one of them.',
    }

  // A Base holds no Markdown, so nothing in it is a code block.
  const block = options.tight ? undefined : blockAt(lines, at)
  if (block && own.some((line) => /^[\s>]*(?:`{3,}|~{3,})/.test(line)))
    return {
      error: `the place is inside the code block at lines ${block.open + 1} to ${Math.min(block.close + 1, lines.length)}. Name a line outside it.`,
    }
  const [{ span, side }] = found
  const after =
    insertBeside(text, span, own.join('\n'), side, { ...options, at }) ?? text
  // A fence left open in the new text would take the rest of the note with it.
  const next = after.split(/\r?\n/)
  const rest = lines.length - at
  if (
    !options.tight &&
    !block &&
    lines.slice(at).some((line) => line.trim()) &&
    blockAt(next, next.length - rest)
  )
    return {
      error:
        'text opens a code block and does not close it, so the rest of the note would become code. Close it.',
    }
  let [from, to] = [at, next.length - rest - 1]
  // In code a line of quote marks is text like any other.
  const isBlank = (line: string) => !(block ? line.trim() : bare(line))
  while (from < to && isBlank(next[from])) from++
  while (to > from && isBlank(next[to])) to--
  return { after, span: { from, to } }
}
