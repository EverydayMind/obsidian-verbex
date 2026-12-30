import type { Context } from '../../agentToolExecution'
import type { AgentLoopDeps } from '../../core/llm/agentLoop'
import type { AgentToolOutcome } from '../../core/llm/toolOutcome'
import { RUN_SCRIPT } from '../../core/script/scriptSwitch'
import { canonicalToolName } from '../../core/tools/toolDefinitions'
import { modelMarker } from '../../i18n/modelMarkers'
import { L } from '../../i18n/modelText'
import type { ToolCallRequest } from '../../types/tool-call.types'

import { sheetText } from './sheetPick'

/** Below this a read is a look at the header, and copying it costs nothing. */
const MANY_ROWS = 10

type ModelToolExecution = Required<
  Pick<AgentLoopDeps, 'executeTool' | 'executeToolBatch'>
>

type RangeEnd = {
  sheet?: unknown
  rows?: unknown
  valueMode?: unknown
  dataExtent?: { outside?: { above?: unknown; below?: unknown } }
}

/** The sheet of a `read_range` result as the script names it, when the read gave all rows of it and they are many. */
function sheetOfRows(
  call: ToolCallRequest,
  outcome: AgentToolOutcome,
): string | undefined {
  if (canonicalToolName(call.name) !== 'plg__excel-hands__read_range')
    return undefined
  const evidence = outcome.evidence
  const path = evidence?.role === 'reading' ? evidence.paths[0] : undefined
  if (!path || !/\.xlsx$/i.test(path)) return undefined
  try {
    // A comparison with another table can stand behind the end of the result.
    const [end] = (outcome.readPage?.continuation ?? '').split('\n\n', 1)
    const { sheet, rows, valueMode, dataExtent } = JSON.parse(end) as RangeEnd
    // The script gets the values of the whole sheet: not the formulas, and not the rows of a part.
    if (
      valueMode === 'formulas' ||
      !dataExtent ||
      dataExtent.outside?.above ||
      dataExtent.outside?.below
    )
      return undefined
    // A quoted name would have to be escaped in the code, and "#" can point to another file.
    return typeof sheet === 'string' &&
      !/["\\#]/.test(sheet) &&
      Array.isArray(rows) &&
      rows.length >= MANY_ROWS
      ? `${path}#${sheetText(sheet)}`
      : undefined
  } catch {
    return undefined
  }
}

/**
 * A model that has the rows of a sheet types them into its code again, and loses some. The instructions at the top do
 * not reach it there, so the way to read the sheet stands right behind the rows, once for every sheet.
 */
export function withSheetCalculationHints<T extends ModelToolExecution>(
  ctx: Pick<
    Context,
    'isPrivateTool' | 'providerSnapshot' | 'definedNames' | 'callableToolNames'
  >,
  execution: T,
): T {
  const told = new Set<string>()
  const observe = (call: ToolCallRequest, outcome: AgentToolOutcome) => {
    if (
      outcome.status !== 'succeeded' ||
      outcome.privateTranscript ||
      ctx.isPrivateTool(call.name) ||
      !(ctx.definedNames ?? ctx.callableToolNames).has(RUN_SCRIPT)
    )
      return outcome
    const sheet = sheetOfRows(call, outcome)
    if (!sheet || told.has(sheet)) return outcome
    told.add(sheet)
    const read = `parseCsv(readText(${JSON.stringify(sheet)}))`
    const suffix = `\n\n${L({
      ko: `${modelMarker('harnessFact', 'ko')} 이 행들로 계산할 때는 이미 받은 값이라도 식이나 코드에 다시 적지 않습니다(길어지고 행이 빠집니다). 표를 집계하는 도구 하나로 되면 그것을 쓰고, 아니면 run_script의 코드가 ${read}로 이 시트를 읽게 합니다.`,
      en: `${modelMarker('harnessFact', 'en')} To calculate with these rows, do not type them into an expression or code again, even though you already have them: it takes longer and rows get lost. If one tool for aggregating tables does it, use that tool; otherwise let the code of run_script read this sheet with ${read}.`,
    })}`
    const page = outcome.readPage
    Object.assign(outcome, {
      displayText: outcome.displayText + suffix,
      ...(page && {
        readPage: { ...page, continuation: page.continuation + suffix },
      }),
      // Deduplication must see that this read carries additional information.
      ...(outcome.repeatOriginalText !== undefined && {
        repeatOriginalText: outcome.repeatOriginalText + suffix,
      }),
    })
    ctx.providerSnapshot?.observations?.extend(call.id, outcome.displayText)
    return outcome
  }
  return {
    ...execution,
    executeTool: async (call) =>
      observe(call, await execution.executeTool(call)),
    executeToolBatch: async (calls) =>
      (await execution.executeToolBatch(calls)).map((outcome, i) =>
        observe(calls[i], outcome),
      ),
  }
}
