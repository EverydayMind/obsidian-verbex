import type { Context } from '../../agentToolExecution'
import type { AgentToolOutcome } from '../../core/llm/toolOutcome'
import {
  FORMAT_REUSE_ROUTE,
  canonicalToolName,
} from '../../core/tools/toolDefinitions'
import { modelMarker } from '../../i18n/modelMarkers'
import { L } from '../../i18n/modelText'
import { HWPX_EXPORTER_PROVIDER_ID } from '../contract'
import { requestExposure } from '../requestTools'

/**
 * Says after a save that this turn has made no Hangul file yet. With a note and slides
 * saved, a model often ends its turn there and offers the file for later. Whether the user
 * asked for the file, for now or for after a look at the draft, is the model's to judge.
 * A file in the format of a sample has its own procedure, and a refused export stays refused.
 */
export async function withRequestedFileFact(
  ctx: Context,
  outcome: AgentToolOutcome,
): Promise<AgentToolOutcome> {
  if (
    ctx.input.signal?.aborted ||
    outcome.status !== 'succeeded' ||
    outcome.mutation !== 'applied' ||
    !(outcome.commit?.destination ?? outcome.changedPath)
  )
    return outcome
  if (FORMAT_REUSE_ROUTE.test((ctx.input.request ?? '').slice(0, 2000)))
    return outcome
  const exporter =
    ctx.ports.providerRegistry?.native
      ?.getEntries()
      .filter(({ providerId }) => providerId === HWPX_EXPORTER_PROVIDER_ID) ??
    []
  const name = exporter.find(({ tool }) => tool.name === 'export_note')?.name
  if (!name) return outcome
  const { toolCalls, writes } = ctx.turnRecord
  if (
    writes.some(({ path }) => /\.hwpx?$/i.test(path)) ||
    toolCalls.some(
      (call) =>
        (call.name === name && call.status === 'rejected') ||
        /^(?:prepare_format_reuse|save_format_decomposition|produce_format_reuse)$/.test(
          call.name,
        ),
    )
  )
    return outcome
  const left = await joinExportTools(
    ctx,
    name,
    exporter.map((entry) => entry.name),
  )
  if (!left) return outcome
  const skipped = left.length
    ? L({
        ko: ` 지금 부를 수 없는 도구: ${left.join(', ')}. 이 단계는 건너뛰고 만들 수 있습니다.`,
        en: ` Tools that cannot be called now: ${left.join(', ')}. The file can be made without these steps.`,
      })
    : ''
  return {
    ...outcome,
    displayText: `${outcome.displayText}\n${modelMarker('harnessFact')} ${L({
      ko: `이번 턴에는 한글 파일(.hwpx)을 아직 만들지 않았습니다. 사용자가 이번에 요청한 결과물이면 노트 초안에서 멈추지 말고 이번 턴에 만드십시오(${name}). 사용자가 초안을 먼저 확인하겠다고 했으면 확인을 받기 전에는 만들지 마십시오.`,
      en: `No Hangul file (.hwpx) has been made in this turn yet. If it is what the user asked for this time, do not stop at the draft note: make it in this turn (${name}). If the user wants to check the draft first, do not make it before they have.`,
    })}${skipped}`,
  }
}

/**
 * The export tools that a Skill chosen for this request asks for, but that the definitions
 * had no room for, join the next request with the save. All of them: with the last step
 * alone in reach, a model that follows the procedure stops before it. Returns those that
 * could not join, or nothing when the export itself is out of reach.
 */
async function joinExportTools(
  ctx: Context,
  name: string,
  exporter: readonly string[],
): Promise<string[] | undefined> {
  const asked = new Set(
    (ctx.input.activeSkills ?? []).flatMap((skill) =>
      (skill.preferredTools ?? []).map(canonicalToolName),
    ),
  )
  const reach = async (tool: string) =>
    ctx.callableToolNames.has(tool) ||
    (asked.has(tool) && (await requestExposure(ctx, tool)).reexposed)
  if (!(await reach(name))) return undefined
  const left: string[] = []
  for (const other of exporter)
    if (other !== name && asked.has(other) && !(await reach(other)))
      left.push(other)
  return left
}
