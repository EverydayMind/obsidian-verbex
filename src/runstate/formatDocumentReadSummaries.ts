import type { DocumentReadFact } from '../core/large-document/documentReadProgress'
import { t } from '../i18n'
import { L } from '../i18n/modelText'
import { inlineCode } from '../utils/inlineCode'

import { unconfirmedCoverageText } from './documentReadCoverageText'

export function formatDocumentReadSummaries(
  groups: Map<
    string,
    {
      fact: DocumentReadFact
      spans: [number, number][]
      lastUnavailable: boolean
    }
  >,
  audience: 'model' | 'ui',
): string[] {
  const unknown =
    audience === 'ui'
      ? [...groups.values()].filter(({ fact }) => fact.state === 'unknown')
          .length
      : 0
  const lines = [...groups]
    .filter(([, { fact }]) => audience !== 'ui' || fact.state !== 'unknown')
    .map(([path, { fact, spans, lastUnavailable }]) => {
      const page = fact.page
      const shown = audience === 'ui' ? inlineCode(path) : path
      if (fact.state === 'unavailable')
        return L({
          ko: `읽기 범위: ${shown} — 읽기 결과 미확인; 새로 조회 필요`,
          en: `Read coverage: ${shown} — read result unconfirmed; query again`,
        })
      if (!page || fact.state === 'unknown' || fact.state === 'invalidated')
        return unconfirmedCoverageText(shown, fact, audience)
      let count = 0,
        end = 0,
        firstGap = 1
      for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
        if (from <= firstGap) firstGap = Math.max(firstGap, to + 1)
        count += Math.max(0, to - Math.max(end, from - 1))
        end = Math.max(end, to)
      }
      const complete =
        count === page.total && (page.total > 0 || fact.state === 'page')
      const lastWarning = lastUnavailable
        ? L({
            ko: '; 최근 읽기 미확인, 새로 조회 필요',
            en: `; latest read unconfirmed, query again`,
          })
        : ''
      const incomplete = lastUnavailable
        ? L({
            ko: `일부만 확인; 미확인 시작=${firstGap}${lastWarning}`,
            en: `Partially confirmed; first unconfirmed=${firstGap}${lastWarning}`,
          })
        : L({
            ko: `일부만 확인; 미확인 시작=${firstGap}. 직전 도구의 유효한 cursor로 이어 읽고, 만료 시 다시 탐색`,
            en: `Partially confirmed; first unconfirmed=${firstGap}. Continue with the previous tool's valid cursor; rediscover if expired`,
          })
      return L({
        ko: `읽기 범위: ${shown} — ${page.scope === 'body-blocks' ? '본문 블록' : '문서'} ${count}/${page.total} ${page.unit}, ${complete ? `해당 범위 전달 완료 (내용·서식 검증과 별도)${lastWarning}` : incomplete}`,
        en: `Read coverage: ${shown} — ${page.scope === 'body-blocks' ? 'body blocks' : 'document'} ${count}/${page.total} ${page.unit}, ${complete ? `range delivery complete (separate from content/format validation)${lastWarning}` : incomplete}`,
      })
    })
  if (unknown)
    lines.push(
      t('ui.useChatStreamManager.unknownReadCoverage', { p0: unknown }),
    )
  return lines
}
