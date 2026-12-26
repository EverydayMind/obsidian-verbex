import type { ContextBudgets } from '../context/contextBudgets'
import { tokenCountPlainText } from '../utils/llm/token'

import { budgetExposureFacts } from './interop/budgetExposureFacts'
import type { selectNativeTools } from './interop/exposurePolicy'
import { reservationNote } from './interop/exposureReservations'
import type { NativeToolEntry } from './interop/NativeProviderHost'
import { reexposeNative } from './interop/reexposeNative'
import {
  renderUnselectedToolFacts,
  unselectedToolFacts,
} from './interop/unselectedToolFacts'
import type { ProviderBudgetDecision } from './providerBudgetPlan'
import { assembleProviderNotes } from './providerNoteAssembly'
import { requestToolsDefinition } from './requestTools'
import type { ProviderRuntime } from './ToolProviderHub'

export async function providerExposureFacts(
  entries: readonly NativeToolEntry[],
  selection: Awaited<ReturnType<typeof selectNativeTools>>,
  reserved: string[],
  host: ProviderRuntime['native'],
  decision: ProviderBudgetDecision,
  budgets: ContextBudgets | undefined,
  otherTokens: number,
  excluded: readonly string[],
  failed: readonly string[] = [],
) {
  const providerName = (id: string) =>
    host?.getStatuses?.().find((s) => s.providerId === id)?.descriptor?.provider
      .name ?? id
  const sent = new Set(selection.definitions.map((d) => d.function.name))
  const active = new Set(
    entries.filter((entry) => sent.has(entry.name)).map((e) => e.providerId),
  )
  const automatic = new Set(selection.automaticProviderIds)
  const blocked = new Set([...excluded, ...decision.demotedTools, ...failed])
  const reasons = new Map(
    selection.availableReasons.map((r) => [r.name, r.reason]),
  )
  const addable = new Set<string>()
  for (const { name, providerId } of entries) {
    if (sent.has(name) || blocked.has(name)) continue
    const reason = reasons.get(name)
    if (
      reason !== 'budget' &&
      reason !== 'budget_blocked' &&
      !(
        reason === 'not_selected' &&
        automatic.has(providerId) &&
        !active.has(providerId)
      )
    )
      continue
    const addition = await reexposeNative(
      entries,
      [name],
      blocked,
      selection.definitions,
      selection.tokens,
      budgets?.input,
    )
    if (addition.names.includes(name)) addable.add(name)
  }
  const facts = budgetExposureFacts(
    entries,
    selection.availableReasons,
    selection.automaticProviderIds,
    reserved,
    providerName,
    sent,
    addable,
  )
  const groups = unselectedToolFacts(
    entries,
    selection,
    [...blocked],
    providerName,
    addable,
  )
  const limit = budgets
    ? Math.min(
        budgets.providerNotes,
        budgets.providerOverhead - selection.tokens - otherTokens,
      )
    : Infinity
  async function notes(parts: string[]) {
    const base = assembleProviderNotes(parts)
    async function withoutFailedTools(failures: readonly string[]) {
      const remaining = groups
        .map((g) => ({
          ...g,
          tools: g.tools.filter((t) => !failures.includes(t.name)),
        }))
        .filter((g) => g.tools.length)
      async function renderFacts(
        fits: Parameters<typeof renderUnselectedToolFacts>[1],
      ) {
        return renderUnselectedToolFacts(
          remaining,
          async (text, names, complete) => {
            if (
              limit !== Infinity &&
              (limit <= 0 ||
                (await tokenCountPlainText(
                  assembleProviderNotes([base, text]),
                )) +
                  (await tokenCountPlainText(
                    JSON.stringify(requestToolsDefinition(names, complete)),
                  )) >
                  limit)
            )
              return false
            return fits(text, names, complete)
          },
        )
      }
      const { text: toolFacts, visibleNames } = await renderFacts(
        async () => true,
      )
      return {
        renderFacts,
        visibleNames,
        providerNotes: assembleProviderNotes([base, toolFacts]),
        toolFacts,
      }
    }
    return {
      baseProviderNotes: base,
      ...(await withoutFailedTools([])),
      withoutFailedTools,
    }
  }
  return {
    ...facts,
    reservation: reservationNote(
      selection.reservations,
      [...sent],
      selection.availableReasons,
      addable,
    ),
    notes,
  }
}
