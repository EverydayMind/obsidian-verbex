import { L } from '../../../i18n/modelText'

import type { MarkdownParagraph } from './markdownFacts'

type Mark = { name: string; line: number }
const SHOWN = 5

/** Plain paragraphs under a heading level written as a role (`<!--hwpx:H3-->`): they come out as body text. */
export const levelsAsRoles = (
  paragraphs: readonly MarkdownParagraph[],
  roles: readonly string[] = [],
): Mark[] =>
  paragraphs.flatMap(({ key, role }) =>
    role &&
    /^H[1-6]$/.test(role.name) &&
    key === `BODY:${role.name}` &&
    !roles.includes(key)
      ? [role]
      : [],
  )

export function levelsAsRolesGuidance(found: Mark[]): string {
  if (!found.length) return ''
  const names = [...new Set(found.map(({ name }) => name))].sort()
  const written = names
    .map((name) => `${name} → \`${'#'.repeat(Number(name[1]))} \``)
    .join(', ')
  const more = found.length > SHOWN ? ' …' : ''
  const shown = found.slice(0, SHOWN)
  return L({
    ko: `제목 단계 이름을 지시로 적은 문단 ${found.length}개(${shown.map((m) => `${m.name}·${m.line}행`).join(', ')}${more}). ${names.join('·')}는 역할 이름이 아니라서 이대로는 일반 본문이 되고 템플릿의 앞 글자도 붙지 않습니다. 지시를 지우고 문단 앞에 제목 기호를 적습니다: ${written}.`,
    en: `${found.length} paragraphs carry a heading level as a directive (${shown.map((m) => `${m.name}·line ${m.line}`).join(', ')}${more}). ${names.join(', ')} is not a role name, so they come out as plain body text without the template's prefix. Remove the directive and start the paragraph with heading marks: ${written}.`,
  })
}
