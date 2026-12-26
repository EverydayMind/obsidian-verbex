import type { Context } from '../../agentToolExecution'
import type { AgentToolOutcome } from '../../core/llm/toolOutcome'
import {
  mayBoxCells,
  tableTaskFact,
  writtenText,
} from '../../core/tools/tableTaskFact'
import { contradictedPairs } from '../../core/vault-facts/askedWeekdays'
import { wrongWeekdayFacts } from '../../core/vault-facts/writtenWeekdayFacts'
import { wrongWeekdays } from '../../core/vault-facts/writtenWeekdays'
import { modelMarker } from '../../i18n/modelMarkers'
import type { ToolCallRequest } from '../../types/tool-call.types'

/** What is certain about the text this call put into the note: a box in a table cell is no task, and a date has one weekday. */
export async function withWrittenNoteFacts(
  ctx: Context,
  call: ToolCallRequest,
  read: () => Promise<string | undefined>,
  outcome: AgentToolOutcome,
): Promise<AgentToolOutcome> {
  const written = writtenText(call.arguments)
  const today = new Date()
  const boxes = mayBoxCells(written, outcome.changedLines !== undefined)
  // The dates in the rest of the note can only clear one of these.
  const days = wrongWeekdays(written, '', today).length > 0
  const asked = contradictedPairs(ctx.input.request ?? '', written)
  if (!boxes && !days && !asked.length) return outcome
  const note = await read()
  if (note === undefined) return outcome
  const table = boxes
    ? tableTaskFact(note, written, outcome.changedLines)
    : undefined
  const facts = [
    ...(table ? [table] : []),
    ...wrongWeekdayFacts(
      days ? wrongWeekdays(written, note, today) : [],
      ctx.input.request,
      asked,
    ),
  ].map((fact) => `${modelMarker('harnessFact')} ${fact}`)
  return facts.length
    ? { ...outcome, displayText: [outcome.displayText, ...facts].join('\n') }
    : outcome
}
