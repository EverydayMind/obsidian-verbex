import {
  type SampleParts,
  missingSampleParts,
} from '../../core/document-jobs/decompose/sampleParts'
import type { ReadyData } from '../../core/document-jobs/jobTypes'
import type { StructureObservation } from '../../core/tools/localChangePreparation'
import { L } from '../../i18n/modelText'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'

import { documentJobFileBytes } from './documentJobFileHash'
import type { HostContext } from './editorActions'

const listed = ({ missing }: SampleParts) =>
  missing
    .map(({ title, under }) =>
      under
        ? L({
            ko: `"${title}"("${under}" 아래)`,
            en: `"${title}" (under "${under}")`,
          })
        : `"${title}"`,
    )
    .join(', ')

/** Nothing has to be looked up for a title that is there with a character wrong. */
const slipFact = ({ slips }: SampleParts, made: boolean) => {
  const titles = slips
    .map(({ title, written }) =>
      L({
        ko: `"${written}"(샘플은 "${title}")`,
        en: `"${written}" (the sample has "${title}")`,
      }),
    )
    .join(', ')
  if (!titles) return ''
  return made
    ? L({
        ko: `[샘플 구성 비교] 초안의 다음 제목은 샘플과 글자가 조금 다릅니다: ${titles}. 잘못 적은 것이면 초안의 그 줄을 고친 뒤 같은 인자로 produce_format_reuse를 다시 부르십시오.`,
        en: `[Compared with the sample's parts] These titles of the draft differ from the sample's in a character or two: ${titles}. If they are slips, correct those lines of the draft and call produce_format_reuse again with the same arguments.`,
      })
    : L({
        ko: `[샘플 구성 비교] 초안의 다음 제목은 샘플과 글자가 조금 다릅니다: ${titles}. 잘못 적은 것이면 초안의 그 줄을 고친 뒤 produce_format_reuse를 부르십시오.`,
        en: `[Compared with the sample's parts] These titles of the draft differ from the sample's in a character or two: ${titles}. If they are slips, correct those lines of the draft, then call produce_format_reuse.`,
      })
}

export type PartsFact = {
  text: string
  observation: Pick<StructureObservation, 'lacksParts' | 'slips'>
}

/** What a draft that was just written lacks of the sample it follows. */
export function draftPartsFact(
  sample: string,
  draft: string,
): PartsFact | undefined {
  const parts = missingSampleParts(sample, draft)
  if (!parts) return
  const lacks =
    parts.missing.length > 0 &&
    L({
      ko: `[샘플 구성 비교] 샘플의 제목·번호 항목 ${parts.total}개 가운데 ${parts.found}개가 초안에 있고, 다음은 없습니다: ${listed(parts)}. 뺄 까닭이 없으면 자료에서 값을 찾아 초안에 넣고 produce_format_reuse를 부르십시오. 일부러 뺐으면 답에서 그 사실을 알리십시오.`,
      en: `[Compared with the sample's parts] Of the sample's ${parts.total} titled or numbered parts, the draft has ${parts.found} and lacks: ${listed(parts)}. Unless there is a reason to leave them out, find the values in the sources, add them to the draft, then call produce_format_reuse. If they were left out on purpose, say so in the answer.`,
    })
  const slips = slipFact(parts, false)
  return {
    text: [lacks, slips].filter(Boolean).join('\n'),
    observation: {
      ...(lacks ? { lacksParts: true as const } : {}),
      ...(slips ? { slips: true as const } : {}),
    },
  }
}

/** Why a draft with these observations would be written once more; empty when nothing was observed. */
export function draftCorrection(observation?: StructureObservation): string {
  const { structure, lacksParts, slips } = observation ?? {}
  const wishes = [
    structure === 'issues' &&
      ((last: boolean) =>
        L({
          ko: `위 초안 구조 사실을 ${last ? '고치려면' : '고치고'}`,
          en: 'correct the draft structure facts above',
        })),
    lacksParts &&
      ((last: boolean) =>
        L({
          ko: `빠진 항목을 ${last ? '넣으려면' : '넣고'}`,
          en: 'add the missing parts',
        })),
    slips &&
      ((last: boolean) =>
        L({
          ko: `잘못 적은 제목을 ${last ? '고치려면' : '고치고'}`,
          en: 'correct the titles',
        })),
  ].filter((wish) => typeof wish === 'function')
  const said = wishes.map((wish, i) => wish(i === wishes.length - 1))
  if (!said.length) return ''
  return L({ ko: said.join(' '), en: `To ${said.join(' and ')}` })
}

/** The text of a job's sample; nothing once the user has made it, or the file it is of, private for the AI. */
export async function sampleReference(
  host: HostContext,
  data: ReadyData,
  samplePath?: string,
): Promise<string | undefined> {
  const path = data.draftContract.reference_text_path
  if (typeof path !== 'string' || !path) return
  if (isAiPrivatePath(path) || (samplePath && isAiPrivatePath(samplePath)))
    return
  return new TextDecoder().decode(await documentJobFileBytes(host, path))
}

/** The same about the draft that a file was just made from. The file itself is not read. */
export async function producedPartsFact(
  host: HostContext,
  data: ReadyData,
  draft: string | undefined,
): Promise<string> {
  if (!draft) return ''
  try {
    const sample = await sampleReference(host, data)
    const parts = sample && missingSampleParts(sample, draft)
    if (!parts) return ''
    const lacks =
      parts.missing.length > 0 &&
      L({
        ko: `[샘플 구성 비교] 이 파일을 만든 초안에는 샘플에 있는 다음 항목이 없습니다: ${listed(parts)}. 자료에서 값을 찾아 초안에 넣고 produce_format_reuse를 다시 부르십시오. 일부러 뺐으면 답에서 그 사실을 알리십시오.`,
        en: `[Compared with the sample's parts] The draft this file was made from lacks these parts of the sample: ${listed(parts)}. Find the values in the sources, add them to the draft, then call produce_format_reuse again. If they were left out on purpose, say so in the answer.`,
      })
    return [lacks, slipFact(parts, true)].filter(Boolean).join('\n')
  } catch {
    // The file exists. A sample that cannot be read again changes nothing about it.
    return ''
  }
}
