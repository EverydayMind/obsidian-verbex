import { L } from '../../i18n/modelText'

import { type DraftCheckKind, draftCheckLabel } from './draftCheckKinds'
import type { DraftPlace } from './draftPlaces'

export type DraftCheckResult =
  | {
      state: 'checked'
      places: DraftPlace[]
      /** Second check only: lines named before that the model left as they were. */
      kept?: number
      /** What was not compared because its request failed. */
      unanswered?: readonly DraftCheckKind[]
      /** Search results were left out because there was too much. */
      trimmed?: boolean
    }
  | { state: 'failed' }
  | { state: 'too_large' }

const MAX_LINES = 3
const MAX_PLACES = 12

/** The places the model is told of. The others may come up in the next check. */
export const toldPlaces = (places: readonly DraftPlace[]): DraftPlace[] =>
  places.slice(0, MAX_PLACES)

/**
 * What the result of the save begins with. With the count only further down, a
 * model that took the first point for wrong went on as if there were no others.
 */
export function draftCheckLead(result: DraftCheckResult): string {
  const left = result.state === 'checked' ? result.places.length : 0
  return left
    ? L({
        ko: `확인할 곳이 ${left}곳 남아 있습니다. `,
        en: `${left} place(s) to check are left. `,
      })
    : ''
}

/** What is added to the result of the save. */
export function draftCheckText(
  path: string,
  draft: string,
  result: DraftCheckResult,
): string {
  const mark = L({ ko: '[대조]', en: '[Source check]' })
  if (result.state !== 'checked')
    return result.state === 'too_large'
      ? L({
          ko: `${mark} 읽은 자료가 많아 저장한 글(${path})을 자료와 대조하지 못했습니다.`,
          en: `${mark} The saved text (${path}) was not compared with its sources because too much was read.`,
        })
      : L({
          ko: `${mark} 요청이 실패해 저장한 글(${path})을 자료와 대조하지 못했습니다.`,
          en: `${mark} The saved text (${path}) was not compared with its sources because the request failed.`,
        })
  const kept = result.kept
    ? L({
        ko: ` 앞서 알린 줄 가운데 ${result.kept}줄은 그대로 있습니다.`,
        en: ` ${result.kept} of the lines named before are unchanged.`,
      })
    : ''
  const missing = [
    result.unanswered?.length
      ? L({
          ko: ` 요청이 실패해 대조하지 못한 것: ${result.unanswered.map(draftCheckLabel).join(', ')}.`,
          en: ` Not compared because the request failed: ${result.unanswered.map(draftCheckLabel).join(', ')}.`,
        })
      : '',
    result.trimmed
      ? L({
          ko: ' 양이 많아 검색 결과는 빼고 읽은 자료와만 대조했습니다.',
          en: ' There was too much to compare, so search results were left out.',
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
    [
      `${index + 1}. ${draftCheckLabel(place.kind)}: ${place.why}`,
      ...(place.source
        ? [
            L({
              ko: `   자료(${place.source.name}): "${place.source.text}"`,
              en: `   Source (${place.source.name}): "${place.source.text}"`,
            }),
          ]
        : []),
      ...place.lines.slice(0, MAX_LINES).map((line) =>
        L({
          ko: `   ${line}줄: ${lines[line - 1]}`,
          en: `   Line ${line}: ${lines[line - 1]}`,
        }),
      ),
      ...(place.lines.length > MAX_LINES
        ? [
            L({
              ko: `   같은 글이 있는 다른 줄: ${place.lines.slice(MAX_LINES).join(', ')}`,
              en: `   Other lines with the same text: ${place.lines.slice(MAX_LINES).join(', ')}`,
            }),
          ]
        : []),
    ].join('\n'),
  )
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
      ko: `${mark} ${result.kept === undefined ? `저장한 글(${path})을 이번에 받은 자료와` : `고친 글(${path})을 다시`} 대조했습니다. 확인할 곳 ${places.length}곳이 저장한 글에 그대로 있습니다.${kept}${missing}`,
      en: `${mark} ${result.kept === undefined ? `The saved text (${path}) was compared with the sources of this turn` : `The changed text (${path}) was compared again`}. ${places.length} place(s) to check stand in the saved text as they are.${kept}${missing}`,
    }),
    ...places,
    L({
      ko: `다음 일을 하기 전에, 지적이 맞으면 그 줄을 고치십시오(replace_in_file의 old_string은 위의 줄 그대로). 같은 내용이 다른 줄에도 있으면 함께 고칩니다.${how} 지적은 서로 별개입니다. 맞지 않는 것은 그것만 그대로 두고 나머지는 고칩니다.`,
      en: `Before you do anything else, correct each line whose point is right (old_string of replace_in_file is the line exactly as above). If the same thing stands in other lines, correct them too.${how} Each point stands on its own: leave only the ones that are wrong as they are, and correct the rest.`,
    }),
  ].join('\n')
}
