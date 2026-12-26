import { L } from '../../i18n/modelText'

import type { LineSpan } from './insertBeside'
import { bare, propertiesEnd } from './markdownLines'

const SHOWN = 60

/**
 * Where the new text stands in the saved note. An answer written without it names the
 * place from memory: text above the title was reported as text under the title.
 */
export function insertedPlace(after: string, span: LineSpan): string {
  const lines = after.split(/\r?\n/)
  const name = (at: number) => {
    const line = lines[at].trim()
    return line.length > SHOWN ? `${line.slice(0, SHOWN)}…` : line
  }
  const [from, to] = [span.from + 1, span.to + 1]
  const next = lines.findIndex((line, i) => i > span.to && bare(line))
  let last = span.from - 1
  while (last >= 0 && !bare(lines[last])) last--
  const beside =
    next >= 0
      ? L({
          ko: `(‘${name(next)}’ 줄의 바로 위)`,
          en: `, right above the line “${name(next)}”`,
        })
      : last > propertiesEnd(lines)
        ? L({
            ko: `(‘${name(last)}’ 줄의 바로 아래)`,
            en: `, right below the line “${name(last)}”`,
          })
        : ''
  return L({
    ko: `새 글은 ${from === to ? from : `${from}~${to}`}번째 줄에 있습니다${beside}.`,
    en: `The new text is at ${from === to ? `line ${from}` : `lines ${from} to ${to}`}${beside}.`,
  })
}
