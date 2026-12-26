import { glyphObservations } from './glyphObservations'
import { classifyMarker } from './hierarchy/markers'
import { type MarkdownParagraph, markdownParagraphs } from './markdownFacts'

type Mark = { paragraph: MarkdownParagraph; symbol: string }
const markKind = (symbol: string) =>
  /^\d/.test(symbol) ? '1.' : (classifyMarker(symbol).series ?? symbol)

/**
 * The marks that belong to the text of the sample itself, by role: the "1." of "□ 1. Applicant",
 * to which the template adds only "□", and the "1." of a section title to which it adds nothing.
 * Called a mistake, the number was taken out of the headings of a form.
 */
export function sampleMarks(
  markdown: string,
  prefixes: Record<string, string>,
): Record<string, string[]> {
  const marks: Record<string, string[]> = {}
  for (const { paragraph, symbol, kind } of glyphObservations(
    markdownParagraphs(markdown),
    prefixes,
  )) {
    const own = (marks[paragraph.key] ??= [])
    if (kind !== 'unknown' && !own.includes(markKind(symbol)))
      own.push(markKind(symbol))
  }
  return Object.fromEntries(
    Object.entries(marks).filter(([, own]) => own.length),
  )
}

/** The marks of a draft that are not of a kind the sample carries in the same role. */
export const withoutSampleMarks = <T extends Mark>(
  found: T[],
  sample: Record<string, string[]> = {},
): T[] =>
  found.filter(
    ({ paragraph, symbol }) =>
      !sample[paragraph.key]?.includes(markKind(symbol)),
  )
