import { L } from '../../../i18n/modelText'

import { classifyMarker } from './hierarchy/markers'
import { codePoints, markdownParagraphs, plainInline } from './markdownFacts'

const MAX_ROLES = 8
/** All of them: a model left out the one section that a list of two and "3 in all" did not name. */
const SHOWN = 16
const LENGTH = 40
/** 1. 1) (1) 가. 가) (가) Ⅰ. — the numbers of Korean documents. "11. 2.(월)" is a date. */
const SECTION_NUMBER =
  /^(?:\d{1,2}[.)](?!\s*\d{1,2}\.(?!\d))|\(\d{1,2}\)|[가나다라마바사아자차카타파하][.)]|\([가나다라마바사아자차카타파하]\)|[Ⅰ-ⅿ]\.?)\s/u

const isBody = (role: string) => !/^H[1-6]/.test(role)
const numbered = (text: string) =>
  SECTION_NUMBER.test(text) || classifyMarker(text).series !== null

/** The paragraphs of the sample that carry a number in their own text, by role, in the form in which they are written. */
function numberedLines(markdown: string): string[][] {
  const roles = new Map<string, string[]>()
  for (const paragraph of markdownParagraphs(markdown)) {
    if (paragraph.list || !numbered(plainInline(paragraph.text).trim()))
      continue
    const level = /^H([1-6])/.exec(paragraph.key)?.[1]
    const line = `${level ? `${'#'.repeat(Number(level))} ` : ''}${paragraph.text.trim().replace(/\s+/g, ' ')}`
    const shown = codePoints(line, LENGTH)
    const lines = roles.get(paragraph.key) ?? []
    lines.push(shown === line ? line : `${shown}…`)
    roles.set(paragraph.key, lines)
  }
  // Every level of heading comes before the body when not all of them can be shown.
  return roles.size > MAX_ROLES
    ? [...roles]
        .sort(([a], [b]) => Number(isBody(a)) - Number(isBody(b)))
        .map(([, lines]) => lines)
    : [...roles.values()]
}

/**
 * The template adds the marks named in the roles. A number that stands in the text of the sample is not among them,
 * and the rule against typed marks alone took the section numbers out of a new document.
 */
export function sampleNumberRule(markdown: string): string {
  const roles = numberedLines(markdown)
  if (!roles.length) return ''
  const more = (rest: number) =>
    rest > 0
      ? L({
          ko: ` 외 ${rest}개(전체는 reference_text_path)`,
          en: ` and ${rest} more (all in reference_text_path)`,
        })
      : ''
  const list =
    roles
      .slice(0, MAX_ROLES)
      .map(
        (lines) =>
          `${lines
            .slice(0, SHOWN)
            .map((line) => `'${line}'`)
            .join('·')}${more(lines.length - SHOWN)}`,
      )
      .join(', ') + more(roles.slice(MAX_ROLES).flat().length)
  // Without the backslash "1. Title" is a Markdown list, which the draft must not have.
  const escaped = roles
    .flat()
    .map((line) => /^\d{1,2}\\[.)]/.exec(line)?.[0])
    .find(Boolean)
  const backslash = escaped
    ? L({
        ko: ` '${escaped}'처럼 역슬래시까지 적어야 목록이 되지 않습니다.`,
        en: ` Write the backslash of '${escaped}' as well: without it the line becomes a list.`,
      })
    : ''
  const rule = L({
    ko: ` 이 샘플은 다음 번호를 글로 적었고 템플릿은 붙이지 않습니다. 새 문서의 같은 자리에도 번호를 글로 적습니다: ${list}.`,
    en: ` This sample writes the following numbers as text, and the template does not add them. Write the number as text in the same places of the new document: ${list}.`,
  })
  return rule + backslash
}
