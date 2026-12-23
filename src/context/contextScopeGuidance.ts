import { localDate } from '../core/vault-facts/dateCalc'
import { L } from '../i18n/modelText'
import type { VerbexContextTrace } from '../verbex/types'

export function hasAutomaticContext(context: VerbexContextTrace): boolean {
  return context.items.some(
    (item) =>
      item.included_in_context &&
      ['wiki', 'bm25', 'semantic', 'wikilink', 'backlink', 'tag'].includes(
        item.source,
      ),
  )
}

export function contextScopeGuidance(
  context: VerbexContextTrace,
  tools?: ReadonlySet<string>,
): string {
  if (!hasAutomaticContext(context) || !tools) return ''
  const today = localDate(new Date())
  const lines = [
    tools.has('read_file') &&
      L({
        ko: '- 답에 필요한 내용이 발췌에 없으면, 없다고 답하지 말고 지금 그 노트나 문서를 읽는 도구를 호출합니다.',
        en: '- If the excerpts do not contain what the answer needs, do not answer that it does not exist; call a tool that reads that note or document now.',
      }),
    (tools.has('query_notes') || tools.has('obsidian_query')) &&
      L({
        ko: '- 건수·전부·"가장 최근"처럼 볼트 전체를 보아야 하는 질문은 위 항목을 세지 말고 지금 노트를 조회하는 도구를 호출합니다.',
        en: '- For questions that need the whole vault, such as counts, "all", or "the most recent", do not count the items above; call a tool that queries notes now.',
      }),
    tools.has('write_file') &&
      L({
        ko: `- 노트나 파일을 만들거나 고쳐 달라는 요청은 자료를 읽은 뒤 파일을 쓰는 도구를 호출해 끝냅니다. 채팅에 적은 본문은 파일이 되지 않습니다. 사용자가 날짜를 정하지 않았으면 새 노트의 날짜에는 오늘인 ${today} 값을 쓰고, 작성자·상태처럼 사용자가 말하지 않은 값은 다른 노트에서 옮기지 말고 비워 둡니다.`,
        en: `- Finish a request to create or change a note or file by calling a tool that writes the file after reading the material. Text written in the chat does not become a file. Unless the user set a date, date a new note today, ${today}; leave values the user did not give, such as the author or status, empty instead of copying them from other notes.`,
      }),
  ].filter(Boolean)
  if (!lines.length) return ''
  return [
    L({
      ko: '## 위 자료의 범위\n위 항목은 볼트 전체가 아니라 검색에 걸린 노트와 문서 일부의 발췌입니다.',
      en: '## Scope of the material above\nThe items above are excerpts of some notes and documents that the search found, not the whole vault.',
    }),
    ...lines,
  ].join('\n')
}

/** Follow-up turns list paths only; said right before the question, where it is heeded. */
export function candidateScopeGuidance(tools?: ReadonlySet<string>): string {
  if (!tools?.has('read_file')) return ''
  return L({
    ko: '\n\n## 위 후보의 범위\n위 후보는 경로만 있고 본문이 없습니다. 답에 필요한 내용이 이전 대화에 없으면, 확인할 수 없다고 답하거나 읽을지 되묻지 말고 지금 그 노트를 읽는 도구를 호출합니다.',
    en: '\n\n## Scope of the candidates above\nThe candidates above are paths without bodies. If the earlier conversation does not contain what the answer needs, do not answer that it cannot be confirmed or ask whether to read; call a tool that reads that note now.',
  })
}

export function contextBodyGuidance(context: VerbexContextTrace): string {
  if (!hasAutomaticContext(context))
    return L({
      ko: '- 아래 본문 포함 항목은 이미 컨텍스트에 있으므로 중복해서 읽지 마세요.',
      en: '- Items with bodies below are already in context; do not read them again.',
    })
  return [
    L({
      ko: '- 아래 항목은 노트 전체가 아니라 검색에 걸린 일부 발췌입니다([L…] 줄 범위). 답에 필요한 내용이 발췌에 없거나 일부만 보이면, 없다고 답하거나 짐작하기 전에 그 노트를 읽기 도구로 읽으세요. 발췌만으로 충분하면 다시 읽지 않습니다.',
      en: '- The items below are excerpts found by search, not whole notes ([L…] line ranges). If what the answer needs is missing or only partly visible in an excerpt, read that note with a read tool before answering that it does not exist or guessing. If the excerpt is enough, do not read it again.',
    }),
    context.items.some(
      (item) => item.source === 'mentioned' && item.included_in_context,
    ) &&
      L({
        ko: '- 첨부 항목의 본문은 이미 컨텍스트에 있으므로 중복해서 읽지 마세요.',
        en: '- Bodies of attached items are already in context; do not read them again.',
      }),
  ]
    .filter(Boolean)
    .join('\n')
}
