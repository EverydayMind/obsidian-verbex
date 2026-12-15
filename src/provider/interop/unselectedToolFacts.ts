import { L } from '../../i18n/modelText'

import type { selectNativeTools } from './exposurePolicy'
import type { NativeToolEntry } from './NativeProviderHost'
import { NATIVE_TOOL_PREFIX, isHostOnlyTool } from './protocol'

type Selection = Awaited<ReturnType<typeof selectNativeTools>>
type Group = {
  id: string
  name: string
  tools: { name: string; title?: string }[]
}

export function unselectedToolFacts(
  entries: readonly NativeToolEntry[],
  selection: Pick<Selection, 'definitions' | 'availableReasons'>,
  blocked: readonly string[],
  providerName: (id: string) => string,
): Group[] {
  const sent = new Set(selection.definitions.map((d) => d.function.name))
  const active = new Set(
    entries.filter((e) => sent.has(e.name)).map((e) => e.providerId),
  )
  const candidates = new Set(
    selection.availableReasons
      .filter((r) => r.reason === 'not_selected')
      .map((r) => r.name),
  )
  const groups = new Map<string, Group>()
  for (const { name, providerId: id, tool } of entries) {
    if (
      isHostOnlyTool(tool) ||
      !active.has(id) ||
      !name.startsWith(NATIVE_TOOL_PREFIX) ||
      sent.has(name) ||
      blocked.includes(name) ||
      !candidates.has(name)
    )
      continue
    const group: Group = groups.get(id) ?? {
      id,
      name: providerName(id),
      tools: [],
    }
    group.tools.push({ name, title: tool.title })
    groups.set(id, group)
  }
  for (const group of groups.values())
    group.tools.sort((a, b) => a.name.localeCompare(b.name, 'en'))
  return [...groups.values()].sort((a, b) => a.id.localeCompare(b.id, 'en'))
}

const clean = (s: string) => s.replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim()
// The plugin's title is shown as written, up to the descriptor's own title
// limit. Budget is kept by the block: titles are all or nothing below.
const MAX_TITLE_CODE_POINTS = 128
function label(tool: Group['tools'][number], titles: boolean) {
  const title =
    titles && tool.title
      ? Array.from(clean(tool.title)).slice(0, MAX_TITLE_CODE_POINTS).join('')
      : ''
  return title ? tool.name + ' (' + title + ')' : tool.name
}

export async function renderUnselectedToolFacts(
  groups: Group[],
  fits: (text: string, names: string[]) => Promise<boolean>,
) {
  const empty = { text: '', visibleNames: [] as string[] }
  if (!groups.length) return empty
  // The source of the titles is stated once, not per tool.
  const heading = (titles: boolean) =>
    titles
      ? L({
          ko: '[호스트 사실: 이번 요청 정의에 없는 도구 — 괄호 안은 플러그인이 붙인 제목]',
          en: '[Host fact: tools absent from this request’s definitions — titles in parentheses come from the plugin]',
        })
      : L({
          ko: '[호스트 사실: 이번 요청 정의에 없는 도구]',
          en: '[Host fact: tools absent from this request’s definitions]',
        })
  const explanation = L({
    ko: '목록의 도구는 이번 요청의 정의에 없다. request_tools는 지정한 이름의 승인·준비 상태와 예산을 확인한다. 추가된 도구는 request_tools 결과를 받은 다음 호출부터 도구 정의에 들어가, 같은 작업 안에서 바로 부를 수 있다. request_tools 자체는 그 도구를 실행하지 않는다.',
    en: 'The listed tools are absent from this request’s definitions. request_tools checks approval, readiness and budget for the specified names. Added tools enter the tool definitions from the call after the request_tools result and can be called right away within the same task. request_tools itself does not run them.',
  })
  const counts = groups.map(() => 0)
  const render = (titles: boolean) => {
    const titled =
      titles &&
      groups.some((g, i) => g.tools.slice(0, counts[i]).some((t) => t.title))
    const lines = [heading(titled)]
    groups.forEach(({ id, name, tools }, i) => {
      const n = counts[i]
      if (!n) return
      const rest = tools.length - n
      const suffix = rest
        ? L({
            ko: ' 외 ' + String(rest) + '개',
            en: ' and ' + String(rest) + ' more',
          })
        : ''
      lines.push(
        clean(name) +
          '(' +
          id +
          '): ' +
          tools
            .slice(0, n)
            .map((t) => label(t, titles))
            .join(', ') +
          suffix,
      )
    })
    return {
      text: [...lines, explanation].join('\n'),
      visibleNames: groups.flatMap((g, i) =>
        g.tools.slice(0, counts[i]).map((t) => t.name),
      ),
    }
  }
  const ok = async ({ text, visibleNames }: ReturnType<typeof render>) =>
    text.length <= 1500 && (await fits(text, visibleNames))
  // Round-robin prefixes. Even the bare names must fit the character cap.
  const order: number[] = []
  let chars = 0
  for (let round = 0; chars <= 1500; round++) {
    const start = order.length
    for (const [i, g] of groups.entries()) {
      if (round >= g.tools.length) continue
      chars += g.tools[round].name.length
      if (chars > 1500) break
      counts[i]++
      order.push(i)
    }
    if (start === order.length) break
  }
  if (chars <= 1500) {
    const full = render(true)
    if (await ok(full)) return full
  }
  while (order.length) {
    const text = render(false)
    if (await ok(text)) return text
    counts[order[order.length - 1]]--
    order.pop()
  }
  return empty
}
