import type { QueryArgs } from './noteQueryArgs'
import { autoCrossTab } from './noteQueryCrossTab'
import { fieldValueFacts } from './noteQueryFieldCheck'
import { valueCounts } from './noteQueryValueCounts'
import type { Note } from './noteQueryValues'

export function fieldSummary(
  notes: Note[],
  fields: string[],
  q: QueryArgs,
): string {
  return (
    valueCounts(notes, fields, q) +
    autoCrossTab(notes, q) +
    fieldValueFacts(notes, q)
  )
}
