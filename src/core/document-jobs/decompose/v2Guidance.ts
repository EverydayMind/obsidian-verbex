import { L } from '../../../i18n/modelText'
import type { JsonObject } from '../../../provider/interop/protocol'
import { MIN_DRAFT_BODY_CODE_POINTS } from '../draftBody'

import { blankDateRule } from './blankDates'
import { codePoints, markdownParagraphs, plainInline } from './markdownFacts'
import { referenceExcerpt } from './referenceExcerpt'
import { sampleNumberRule } from './sampleNumbers'

const SHOWN_NAMES = 12

/** The comments of the named roles themselves: a model wrote the placeholder of a general rule into its draft. */
function roleCommentRule(names: string[]): string {
  const rest = names.length - SHOWN_NAMES
  const list = names
    .slice(0, SHOWN_NAMES)
    .map((name) => `<!--hwpx:${name}-->`)
    .join(', ')
  if (!list)
    return L({
      ko: ' 문단 앞에 역할 주석을 쓰지 않습니다.',
      en: ' Do not write role comments before paragraphs.',
    })
  const more =
    rest > 0
      ? L({
          ko: ` 외 ${rest}개(roles에 있음)`,
          en: ` and ${rest} more (in roles)`,
        })
      : ''
  return L({
    ko: ` 이름 있는 역할의 문단에만 바로 앞 줄에 그 주석을 씁니다(뒤 부연은 선택): ${list}${more}. 다른 문단에는 주석을 쓰지 않습니다.`,
    en: ` Only before a paragraph of a named role, write its comment on the immediately preceding line (an explanation after it is optional): ${list}${more}. Write no comment before other paragraphs.`,
  })
}

export function rolePrefixes(
  markers: string[],
  prefixes: Record<string, string>,
) {
  return Object.fromEntries(
    markers
      .filter(
        (key) =>
          /^(H[1-6]|BODY)(?::(.+))?$/.test(key) &&
          Object.prototype.hasOwnProperty.call(prefixes, key),
      )
      .map((key) => [key, prefixes[key]]),
  )
}

export function v2Guidance(
  markers: string[],
  prefixes: Record<string, string>,
  markdown: string,
) {
  const paragraphs = markdownParagraphs(markdown)
  const draftText = markdown.replace(
    /^<!-- hwpx:fixed[ \t]*\r?\n[\s\S]*?-->/gm,
    '',
  )
  const roles: JsonObject = {}
  const mappings = new Set<string>()
  const names = new Set<string>()
  for (const marker of markers) {
    const match = /^(H[1-6]|BODY)(?::(.+))?$/.exec(marker)
    if (!match) continue
    if (match[2]) names.add(match[2])
    const shape =
      match[1] === 'BODY'
        ? L({ ko: '일반 본문', en: 'plain body paragraph' })
        : '#'.repeat(Number(match[1].slice(1))) +
          L({ ko: ' 제목', en: ' heading' })
    const syntax = `${match[2] ? L({ ko: `바로 앞 줄에 <!--hwpx:${match[2]}-->; `, en: `on the immediately preceding line: <!--hwpx:${match[2]}-->; ` }) : ''}${shape}`
    const prefix = prefixes[marker] ?? ''
    const examples = paragraphs.filter((p) => p.key === marker && !p.list)
    roles[marker] = codePoints(
      `${syntax}.${prefix ? L({ ko: ` 템플릿이 붙이는 앞 글자: '${prefix}'.`, en: ` Prefix added by the template: '${prefix}'.` }) : ''}${examples.length ? L({ ko: ` 원본 예: '${codePoints(plainInline(examples[0].text), 40)}' (${examples.length}문단)`, en: ` Source example: '${codePoints(plainInline(examples[0].text), 40)}' (${examples.length} paragraphs)` }) : ''}`,
      500,
    )
    if (prefix.trim())
      mappings.add(`'${prefix.trim().replace(/\s+/g, ' ')}' → ${syntax}`)
  }
  return {
    roles,
    syntax_guidance:
      L({
        ko: '위계는 제목 단계(#~######)로 씁니다. 문단 앞에 기호·번호 글자(□ ㅇ - · * ※ 󰊱 ① 1.)를 쓰지 않습니다. 그 글자는 roles에 적힌 대로 템플릿이 붙입니다. Markdown 목록(-·*·1.)도 쓰지 않습니다.',
        en: 'Express hierarchy using heading levels (# through ######). Do not write symbol or numbering prefixes (□ ㅇ - · * ※ 󰊱 ① 1.) before paragraphs. The template adds those characters as specified in roles. Do not use Markdown lists (-·*·1.) either.',
      }) +
      roleCommentRule([...names]) +
      (mappings.size
        ? L({ ko: ' 원본 앞 글자 대응: ', en: ' Source prefix mapping: ' }) +
          [...mappings].join(', ')
        : '') +
      sampleNumberRule(draftText) +
      ' ' +
      L({
        ko: `초안 본문은 ${MIN_DRAFT_BODY_CODE_POINTS}자 이상이어야 합니다(frontmatter, 주석, 자리표시만 있는 줄은 세지 않음).`,
        en: `The draft body must contain at least ${MIN_DRAFT_BODY_CODE_POINTS} characters (excluding frontmatter, comments, and lines containing only placeholders).`,
      }) +
      blankDateRule(draftText),
    reference_excerpt: referenceExcerpt(draftText),
  }
}
