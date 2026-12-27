/**
 * Replaces whole lines given by their numbers, so that a long block need not be
 * copied to be found. The first line is given as text too: it shows that the
 * numbers still point at the same block.
 */
import { L } from '../../i18n/modelText'

import { blockAt } from './markdownLines'

export type LineRange = { from: number; to: number }
/** `note` is for the caller when the range was not taken as it was given. */
type Replaced = { after: string; note?: string } | { error: string }

/** The range, undefined when no line is given, or null when the two do not make a range. */
export function lineRange(
  start: unknown,
  end: unknown,
): LineRange | null | undefined {
  if (start == null && end == null) return undefined
  const [from, to] = [start, end].map(Number)
  return Number.isInteger(from) &&
    Number.isInteger(to) &&
    from >= 1 &&
    to >= from
    ? { from, to }
    : null
}

const shown = (line: string): string =>
  JSON.stringify(line.length > 80 ? `${line.slice(0, 80)}…` : line)

/** How the first line of the block is told apart. Its indentation counts when a line has it. */
function sameAs(wanted: string, lines: string[]): (line: string) => boolean {
  // Some models write the break after the first line as the two characters \n.
  const forms = [wanted, wanted.split('\\n')[0]]
  for (const form of forms)
    for (const plain of [
      (line: string) => line.trimEnd(),
      (line: string) => line.trim(),
    ])
      if (lines.some((line) => plain(line) === plain(form)))
        return (line) => plain(line) === plain(form)
  return () => false
}

/** A caller that counts its own text is easily off by the empty line at its end. */
const LOOSE_END = 2

export function replaceLines(
  text: string,
  range: LineRange,
  first: string,
  added: string,
): Replaced {
  const raw = text.split('\n')
  const count = raw.at(-1) === '' ? raw.length - 1 : raw.length
  const { from } = range
  if (from > count) return { error: `The file has ${count} lines.` }
  // Farther behind the end, the numbers can be those of an older, longer file.
  if (range.to > count + LOOSE_END)
    return {
      error: `The file has ${count} lines. To replace everything from line ${from} on, give end_line ${count}.`,
    }
  const to = Math.min(range.to, count)
  const plain = raw.map((line) => line.replace(/\r$/, ''))

  const old = first.split(/\r?\n/)
  const blank = Math.max(
    0,
    old.findIndex((line) => line.trim()),
  )
  const same = sameAs(old[blank], plain)
  // The block may be given with the blank lines before it.
  const led = plain.slice(from - 1, from - 1 + blank)
  if (
    !same(plain[from - 1]) &&
    (led.some((line) => line.trim()) || !same(plain[from - 1 + blank] ?? ''))
  ) {
    const at = plain.flatMap((line, i) => (same(line) ? [i + 1] : []))
    const where = at.length
      ? ` That line is at ${at.slice(0, 5).join(', ')}${at.length > 5 ? ', …' : ''}.`
      : ''
    return {
      error: `Line ${from} of the file is ${shown(plain[from - 1])}, not ${shown(old[blank])}.${where} Read the block again for its line numbers; old_string is the first line of the block.`,
    }
  }

  const given = added === '' ? [] : added.replace(/\r?\n$/, '').split(/\r?\n/)
  // What follows must stand inside or outside the same code block as before.
  const next = from - 1 + given.length
  const whole = [...plain.slice(0, from - 1), ...given, ...plain.slice(to)]
  const was = blockAt(plain, to)
  const is = blockAt(whole, next)
  if (
    // A block that ran open to the end of the file has nothing after it.
    !(was && to === count) &&
    (was ? was.close - to : -1) !== (is ? is.close - next : -1)
  ) {
    const close = Math.min((was?.close ?? 0) + 1, count)
    return {
      error:
        was && was.open >= from - 1
          ? `end_line ${to} cuts the code block at lines ${was.open + 1} to ${close}. Give end_line ${close} to replace the whole block.`
          : 'new_string opens or closes a code block, and the lines after it would change with it. Give the whole block, from its first fence to its last.',
    }
  }

  // Each line keeps the line end of the one it stands for.
  const end = (i: number): string => {
    const line = Math.min(from - 1 + i, to - 1)
    return raw[line === raw.length - 1 ? line - 1 : line]?.endsWith('\r')
      ? '\r'
      : ''
  }
  const out = [
    ...raw.slice(0, from - 1),
    ...given.map((line, i) => line + end(i)),
    ...raw.slice(to),
  ]
  if (to === raw.length && out.length)
    out[out.length - 1] = out[out.length - 1].replace(/\r$/, '')
  const after = out.join('\n')
  if (range.to === to) return { after }
  // Should the file have become shorter meanwhile, the line that went last tells it.
  const last =
    plain
      .slice(from - 1, to)
      .filter((line) => line.trim())
      .at(-1) ?? ''
  return {
    after,
    note: L({
      ko: `파일이 ${to}번째 줄에서 끝나서 end_line ${range.to} 대신 거기까지 바꿨습니다. 바꾼 부분의 마지막 줄: ${shown(last)}`,
      en: `The file ends at line ${to}, so the block was replaced up to there instead of end_line ${range.to}. The last line replaced: ${shown(last)}`,
    }),
  }
}
