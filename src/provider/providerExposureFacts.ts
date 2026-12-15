import type { ContextBudgets } from '../context/contextBudgets'
import { tokenCountPlainText } from '../utils/llm/token'

import { budgetExposureFacts } from './interop/budgetExposureFacts'
import type { selectNativeTools } from './interop/exposurePolicy'
import type { NativeToolEntry } from './interop/NativeProviderHost'
import {
  renderUnselectedToolFacts,
  unselectedToolFacts,
} from './interop/unselectedToolFacts'
import type { ProviderBudgetDecision } from './providerBudgetPlan'
import { assembleProviderNotes } from './providerNoteAssembly'
import { requestToolsDefinition } from './requestTools'
import type { ProviderRuntime } from './ToolProviderHub'

export function providerExposureFacts(
  entries: readonly NativeToolEntry[],
  selection: Awaited<ReturnType<typeof selectNativeTools>>,
  reserved: string[],
  host: ProviderRuntime['native'],
  decision: ProviderBudgetDecision,
  budgets: ContextBudgets | undefined,
  otherTokens: number,
  failed: readonly string[] = [],
) {
  const providerName = (id: string) =>
    host?.getStatuses?.().find((s) => s.providerId === id)?.descriptor?.provider
      .name ?? id
  const facts = budgetExposureFacts(
    entries,
    selection.availableReasons,
    selection.automaticProviderIds,
    reserved,
    providerName,
  )
  const groups = unselectedToolFacts(
    entries,
    selection,
    [...decision.demotedTools, ...failed],
    providerName,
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
        fits: (text: string, names: string[]) => Promise<boolean>,
      ) {
        return renderUnselectedToolFacts(remaining, async (text, names) => {
          if (
            limit !== Infinity &&
            (limit <= 0 ||
              (await tokenCountPlainText(assembleProviderNotes([base, text]))) +
                (await tokenCountPlainText(
                  JSON.stringify(requestToolsDefinition(names)),
                )) >
                limit)
          )
            return false
          return fits(text, names)
        })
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
  return { ...facts, notes }
}
