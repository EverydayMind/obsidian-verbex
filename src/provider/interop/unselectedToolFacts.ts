import { L } from '../../i18n/modelText'

import type { selectNativeTools } from './exposurePolicy'
import type { NativeToolEntry } from './NativeProviderHost'
import { NATIVE_TOOL_PREFIX, isHostOnlyTool, nativeToolName } from './protocol'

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
  addable: ReadonlySet<string> = new Set(),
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
      !name.startsWith(NATIVE_TOOL_PREFIX) ||
      sent.has(name) ||
      blocked.includes(name) ||
      !(addable.has(name) || (active.has(id) && candidates.has(name)))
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

// `titles` and `names` write every name out. `joined` writes the part that a
// plugin's names share once, so that all of them fit where a list of full
// names had to be cut: a model cannot ask for a tool it is not shown.
type Form = 'titles' | 'names' | 'joined'
const MAX_BLOCK_CHARACTERS = 1500

function heading(form: Form) {
  if (form === 'titles')
    return L({
      ko: '[호스트 사실: 이번 요청 정의에 없는 도구 — 괄호 안은 플러그인이 붙인 제목]',
      en: '[Host fact: tools absent from this request’s definitions — titles in parentheses come from the plugin]',
    })
  if (form === 'joined')
    return L({
      ko: '[호스트 사실: 이번 요청 정의에 없는 도구 — 도구 이름은 { } 앞의 말에 { } 안의 이름 하나를 붙인 것]',
      en: '[Host fact: tools absent from this request’s definitions — a tool name is the text before { } plus one name inside { }]',
    })
  return L({
    ko: '[호스트 사실: 이번 요청 정의에 없는 도구]',
    en: '[Host fact: tools absent from this request’s definitions]',
  })
}

function line({ id, name, tools }: Group, shown: number, form: Form) {
  const rest = tools.length - shown
  const suffix = rest
    ? L({
        ko: ' 외 ' + String(rest) + '개',
        en: ' and ' + String(rest) + ' more',
      })
    : ''
  const listed = tools.slice(0, shown)
  if (form !== 'joined')
    return (
      clean(name) +
      '(' +
      id +
      '): ' +
      listed.map((t) => label(t, form === 'titles')).join(', ') +
      suffix
    )
  const head = nativeToolName(id, '')
  const names = listed.map((t) => t.name.slice(head.length)).join(', ')
  return clean(name) + ': ' + head + (shown > 1 ? `{${names}}` : names) + suffix
}

/** The block with the first `order.length` names, one plugin after the other. */
function render(groups: Group[], order: readonly number[], form: Form) {
  const explanation = L({
    ko: '목록의 도구는 이번 요청의 정의에 없다. request_tools는 지정한 이름의 승인·준비 상태와 예산을 확인한다. 추가된 도구는 request_tools 결과를 받은 다음 호출부터 도구 정의에 들어가, 같은 작업 안에서 바로 부를 수 있다. request_tools 자체는 그 도구를 실행하지 않는다.',
    en: 'The listed tools are absent from this request’s definitions. request_tools checks approval, readiness and budget for the specified names. Added tools enter the tool definitions from the call after the request_tools result and can be called right away within the same task. request_tools itself does not run them.',
  })
  const parts = groups
    .map((group, i) => ({ group, shown: order.filter((k) => k === i).length }))
    .filter(({ shown }) => shown)
  return {
    text: [
      heading(form),
      ...parts.map(({ group, shown }) => line(group, shown, form)),
      explanation,
    ].join('\n'),
    visibleNames: parts.flatMap(({ group, shown }) =>
      group.tools.slice(0, shown).map((t) => t.name),
    ),
    complete: order.length === groups.reduce((n, g) => n + g.tools.length, 0),
  }
}

/** `complete` says whether the block names every tool that can be added. */
export async function renderUnselectedToolFacts(
  groups: Group[],
  fits: (text: string, names: string[], complete: boolean) => Promise<boolean>,
) {
  // Round-robin, so that a cut leaves every plugin its first names.
  const order: number[] = []
  const longest = Math.max(0, ...groups.map((g) => g.tools.length))
  for (let round = 0; round < longest; round++)
    groups.forEach((g, i) => {
      if (round < g.tools.length) order.push(i)
    })
  const none = { text: '', visibleNames: [] as string[] }
  if (!order.length) return { ...none, complete: true }
  const attempt = async (form: Form, shown: number) => {
    const block = render(groups, order.slice(0, shown), form)
    const { text, visibleNames, complete } = block
    return text.length <= MAX_BLOCK_CHARACTERS &&
      (await fits(text, visibleNames, complete))
      ? block
      : undefined
  }
  const titled = groups.some((g) => g.tools.some((t) => t.title))
  for (const form of ['titles', 'names', 'joined'] as const) {
    if (form === 'titles' && !titled) continue
    const all = await attempt(form, order.length)
    if (all) return all
  }
  const most = async (form: Form) => {
    let best = { ...none, complete: false }
    let low = 1
    let high = order.length - 1
    while (low <= high) {
      const middle = Math.floor((low + high) / 2)
      const block = await attempt(form, middle)
      if (block) best = block
      if (block) low = middle + 1
      else high = middle - 1
    }
    return best
  }
  // The joined form has the longer heading: with little room, full names win.
  const [plain, joined] = [await most('names'), await most('joined')]
  return joined.visibleNames.length > plain.visibleNames.length ? joined : plain
}
