import { L } from '../../i18n/modelText'

import { type DraftCheckKind, draftCheckLabel } from './draftCheckKinds'
import { type DraftPlace, MAX_LINE_CHARS, lineExcerpt } from './draftPlaces'

export type DraftCheckResult =
  | {
      state: 'checked'
      places: DraftPlace[]
      /** Places left out because of the count or character cap. */
      omitted?: readonly DraftPlace[]
      /** Second check only: lines named before that the model left as they were. */
      kept?: number
      /** What was not compared because its request failed. */
      unanswered?: readonly DraftCheckKind[]
      /** What was only partly compared because a follow-up request failed. */
      partial?: readonly DraftCheckKind[]
      /** Search results were left out because there was too much. */
      trimmed?: boolean
    }
  | { state: 'failed' }
  | { state: 'too_large' }
  | { state: 'turn_limit' }
  | { state: 'unreadable' }

const MAX_LINES = 3
const MAX_PLACES = 12
const MAX_PLACES_CHARS = 12_000
const MAX_OMITTED_LINES = 20

function formatDraftLine(
  draft: string,
  lines: readonly string[],
  line: number,
  quote: string,
): string {
  const text = lines[line - 1] ?? ''
  if (text.length > MAX_LINE_CHARS) {
    const part = lineExcerpt(draft, line, quote, MAX_LINE_CHARS)
    return L({
      ko: `   ${line}줄의 일부: ${part}`,
      en: `   Part of line ${line}: ${part}`,
    })
  }
  return L({
    ko: `   ${line}줄: ${text}`,
    en: `   Line ${line}: ${text}`,
  })
}

function formatDraftPlace(
  place: DraftPlace,
  index: number,
  lines: readonly string[],
  draft: string,
): string {
  return [
    `${index + 1}. ${draftCheckLabel(place.kind)}: ${place.why}`,
    ...(place.source
      ? [
          L({
            ko: `   자료(${place.source.name}): "${place.source.text}"`,
            en: `   Source (${place.source.name}): "${place.source.text}"`,
          }),
        ]
      : []),
    ...place.lines
      .slice(0, MAX_LINES)
      .map((line) => formatDraftLine(draft, lines, line, place.quote)),
    ...(place.lines.length > MAX_LINES
      ? [
          L({
            ko: `   같은 글이 있는 다른 줄: ${place.lines.slice(MAX_LINES).join(', ')}`,
            en: `   Other lines with the same text: ${place.lines.slice(MAX_LINES).join(', ')}`,
          }),
        ]
      : []),
  ].join('\n')
}

/**
 * Picks which places fit within the count and character caps in one step.
 * Keeps the original order whenever everything fits; only when some must be
 * omitted are places not yet named for this note put first.
 */
export function selectPlaces(
  places: readonly DraftPlace[],
  draft: string,
  named: ReadonlyMap<string, ReadonlySet<DraftCheckKind>>,
  wasOmitted?: (place: DraftPlace, placeLines: readonly string[]) => boolean,
): { shown: DraftPlace[]; omitted: DraftPlace[] } {
  if (!places.length) return { shown: [], omitted: [] }
  const lines = draft.split(/\r?\n/)
  if (places.length <= MAX_PLACES) {
    let total = 0
    for (let i = 0; i < places.length; i++) {
      const block = formatDraftPlace(places[i], i, lines, draft)
      total += i ? block.length + 1 : block.length
    }
    if (places.length === 1 || total <= MAX_PLACES_CHARS)
      return { shown: [...places], omitted: [] }
  }
  const alreadyNamed = (place: DraftPlace) => {
    const placeLines = place.lines.map((line) => lines[line - 1])
    return (
      !wasOmitted?.(place, placeLines) &&
      placeLines.every((line) => named.get(line)?.has(place.kind))
    )
  }
  const ordered = [
    ...places.filter((place) => !alreadyNamed(place)),
    ...places.filter(alreadyNamed),
  ]
  const shown: DraftPlace[] = []
  const omitted: DraftPlace[] = []
  let chars = 0
  let full = false
  for (const place of ordered) {
    if (full || shown.length >= MAX_PLACES) {
      omitted.push(place)
      continue
    }
    const block = formatDraftPlace(place, shown.length, lines, draft)
    const added = shown.length ? block.length + 1 : block.length
    if (shown.length > 0 && chars + added > MAX_PLACES_CHARS) {
      full = true
      omitted.push(place)
      continue
    }
    shown.push(place)
    chars += added
  }
  return { shown, omitted }
}

/**
 * What the result of the save begins with. With the count only further down, a
 * model that took the first point for wrong went on as if there were no others.
 */
export function draftCheckLead(result: DraftCheckResult): string {
  const left =
    result.state === 'checked'
      ? result.places.length + (result.omitted?.length ?? 0)
      : 0
  return left
    ? L({
        ko: `확인할 곳이 ${left}곳 남아 있습니다. `,
        en: `${left} place(s) to check are left. `,
      })
    : ''
}

function noticeText(
  mark: string,
  path: string,
  state: Exclude<DraftCheckResult['state'], 'checked'>,
): string {
  switch (state) {
    case 'too_large':
      return L({
        ko: `${mark} 글과 자료를 합친 양이 한 번에 대조할 수 있는 양을 넘어 저장한 글(${path})을 자료와 대조하지 못했습니다.`,
        en: `${mark} The saved text (${path}) was not compared with its sources because the text and the sources together are more than can be compared at once.`,
      })
    case 'turn_limit':
      return L({
        ko: `${mark} 한 번에 대조하는 횟수를 다 써서 저장한 글(${path})을 자료와 대조하지 못했습니다.`,
        en: `${mark} The saved text (${path}) was not compared with its sources because the checks for this turn are used up.`,
      })
    case 'unreadable':
      return L({
        ko: `${mark} 저장한 글(${path})을 다시 읽지 못해 자료와 대조하지 못했습니다.`,
        en: `${mark} The saved text (${path}) could not be read back, so it was not compared with its sources.`,
      })
    case 'failed':
      return L({
        ko: `${mark} 요청이 실패해 저장한 글(${path})을 자료와 대조하지 못했습니다.`,
        en: `${mark} The saved text (${path}) was not compared with its sources because the request failed.`,
      })
  }
}

/** What is added to the result of the save. */
export function draftCheckText(
  path: string,
  draft: string,
  result: DraftCheckResult,
): string {
  const mark = L({ ko: '[대조]', en: '[Source check]' })
  if (result.state !== 'checked') return noticeText(mark, path, result.state)
  const kept = result.kept
    ? L({
        ko: ` 앞서 알린 줄 가운데 ${result.kept}줄은 그대로 있습니다.`,
        en: ` ${result.kept} of the lines named before are unchanged.`,
      })
    : ''
  const omittedLineNumbers = result.omitted?.length
    ? [...new Set(result.omitted.flatMap((place) => place.lines))].sort(
        (a, b) => a - b,
      )
    : []
  const omittedLines = omittedLineNumbers.slice(0, MAX_OMITTED_LINES).join(', ')
  const moreOmittedLines = Math.max(
    0,
    omittedLineNumbers.length - MAX_OMITTED_LINES,
  )
  const missing = [
    result.unanswered?.length
      ? L({
          ko: ` 요청이 실패해 대조하지 못한 것: ${result.unanswered.map(draftCheckLabel).join(', ')}.`,
          en: ` Not compared because the request failed: ${result.unanswered.map(draftCheckLabel).join(', ')}.`,
        })
      : '',
    result.partial?.length
      ? L({
          ko: ` 요청이 실패해 끝까지 대조하지 못한 것: ${result.partial.map(draftCheckLabel).join(', ')}.`,
          en: ` Only partly compared because a request failed: ${result.partial.map(draftCheckLabel).join(', ')}.`,
        })
      : '',
    result.trimmed
      ? L({
          ko: ' 양이 많아 검색 결과는 빼고 읽은 자료와만 대조했습니다.',
          en: ' There was too much to compare, so search results were left out.',
        })
      : '',
    result.omitted?.length
      ? moreOmittedLines > 0
        ? L({
            ko: ` 이 밖에 ${result.omitted.length}곳은 적지 않았습니다(${omittedLines}줄 외 ${moreOmittedLines}줄).`,
            en: ` ${result.omitted.length} more place(s) are not listed (line(s) ${omittedLines} and ${moreOmittedLines} more).`,
          })
        : L({
            ko: ` 이 밖에 ${result.omitted.length}곳은 적지 않았습니다(${omittedLines}줄).`,
            en: ` ${result.omitted.length} more place(s) are not listed (line(s) ${omittedLines}).`,
          })
      : '',
  ].join('')
  if (!result.places.length)
    return (
      (result.kept === undefined
        ? L({
            ko: `${mark} 저장한 글(${path})을 이번에 받은 자료와 대조했습니다. 확인할 곳을 찾지 못했습니다.`,
            en: `${mark} The saved text (${path}) was compared with the sources of this turn. Nothing to check was found.`,
          })
        : L({
            ko: `${mark} 고친 글(${path})을 다시 대조했습니다. 새로 확인할 곳은 없습니다.`,
            en: `${mark} The changed text (${path}) was compared again. There is nothing new to check.`,
          })) +
      kept +
      missing
    )
  const lines = draft.split(/\r?\n/)
  const places = result.places.map((place, index) =>
    formatDraftPlace(place, index, lines, draft),
  )
  const total = result.places.length + (result.omitted?.length ?? 0)
  const has = (kind: DraftCheckKind) =>
    result.places.some((place) => place.kind === kind)
  const how = [
    has('internal')
      ? L({
          ko: ' 밖에 알리지 않기로 한 것은 규정이 알리지 말라고 한 바로 그 말만 지우고, 알려 드릴 수 없다는 것만 적습니다. 알려 드릴 수 없다고만 적은 줄을 지적했으면 그 지적은 맞지 않습니다. 요청이 물은 수치·일정은 그 규정이 말한 것이 아니면 그대로 둡니다.',
          en: ' Where something must not be told outside, remove only the very words the rule forbids and say only that they cannot be disclosed. A point about a line that only says so is wrong. Keep figures and dates that the request asks for unless the rule speaks of them.',
        })
      : '',
    has('unanswered')
      ? L({
          ko: ' 물음에 바로 답하지 않은 곳은 자료에 있는 답을 그 자리의 첫 문장으로 적고, 자료에서 정해지지 않은 것이면 아직 정해지지 않았다고, 밖에 알리지 않기로 한 것이면 알려 드릴 수 없다고 적습니다.',
          en: ' Where a question is not answered directly, make the answer in the sources the first sentence there; if the sources leave it open, say that it is not decided yet; if it must not be told outside, say that it cannot be disclosed.',
        })
      : '',
  ].join('')
  return [
    L({
      ko: `${mark} ${result.kept === undefined ? `저장한 글(${path})을 이번에 받은 자료와` : `고친 글(${path})을 다시`} 대조했습니다. 확인할 곳 ${total}곳이 저장한 글에 그대로 있습니다.${kept}${missing}`,
      en: `${mark} ${result.kept === undefined ? `The saved text (${path}) was compared with the sources of this turn` : `The changed text (${path}) was compared again`}. ${total} place(s) to check stand in the saved text as they are.${kept}${missing}`,
    }),
    ...places,
    L({
      ko: `다음 일을 하기 전에, 지적이 맞으면 그 줄을 고치십시오(replace_in_file의 old_string은 위의 줄 그대로). 같은 내용이 다른 줄에도 있으면 함께 고칩니다.${how} 지적은 서로 별개입니다. 맞지 않는 것은 그것만 그대로 두고 나머지는 고칩니다.`,
      en: `Before you do anything else, correct each line whose point is right (old_string of replace_in_file is the line exactly as above). If the same thing stands in other lines, correct them too.${how} Each point stands on its own: leave only the ones that are wrong as they are, and correct the rest.`,
    }),
  ].join('\n')
}
