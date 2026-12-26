import { budgetToolNote } from './budgetToolList'
import type { AvailableExposureReason } from './exposureReasons'
import type { NativeToolEntry } from './NativeProviderHost'

export function budgetExposureFacts(
  entries: readonly NativeToolEntry[],
  reasons: readonly AvailableExposureReason[],
  automaticIds: readonly string[],
  reservedNames: readonly string[],
  providerName: (id: string) => string,
  sent: ReadonlySet<string>,
  addable: ReadonlySet<string> = new Set(),
) {
  const reserved = new Set(reservedNames)
  const omittedProviders: { id: string; name: string; tools: string[] }[] = []
  const notes: string[] = []
  for (const id of new Set(entries.map((entry) => entry.providerId))) {
    const tools = entries.filter((entry) => entry.providerId === id)
    const reason = (name: string) =>
      reasons.find((item) => item.name === name)?.reason
    const missing = tools.filter(
      ({ name }) =>
        !sent.has(name) &&
        !addable.has(name) &&
        ['budget', 'budget_blocked'].includes(reason(name) ?? ''),
    )
    if (!missing.length) continue
    const name = providerName(id)
    const whole = !tools.some((entry) => sent.has(entry.name))
    if (whole && !automaticIds.includes(id)) continue
    if (whole)
      omittedProviders.push({
        id,
        name,
        tools: missing.map((entry) => entry.name),
      })
    const shown = missing
      .map((entry) => entry.name)
      .filter((tool) => !reserved.has(tool))
    if (!shown.length) continue
    notes.push(budgetToolNote(id, name, whole, shown))
  }
  return { omittedProviders, note: notes.join('\n') }
}
