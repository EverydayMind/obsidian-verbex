import type { RequestMessage } from '../types/llm/request'

type Notes = { baseProviderNotes: string; toolFacts: string }

export function systemWithToolFacts(prompt: string, facts?: string) {
  return facts ? prompt + '\n\n' + facts : prompt
}

/** Refresh only the host block in system text. Keep plugin guidance in the packed turn. */
export function refreshTurnNotes(
  messages: RequestMessage[],
  previous: Notes,
  next: Notes,
) {
  const system = messages[0]
  if (
    previous.toolFacts !== next.toolFacts &&
    system?.role === 'system' &&
    typeof system.content === 'string'
  ) {
    const old = previous.toolFacts
    const prompt = old
      ? system.content.replace('\n\n' + old, '')
      : system.content
    system.content = systemWithToolFacts(prompt, next.toolFacts)
  }
  const before = previous.baseProviderNotes
  const after = next.baseProviderNotes
  if (before === after) return
  // Same placement rule as before WP3f: replace wherever the old notes are,
  // else append to the first message. A function replacement keeps `$` literal.
  let replaced = false
  for (const m of messages)
    if (before && typeof m.content === 'string' && m.content.includes(before)) {
      m.content = m.content.replace(before, () => after)
      replaced = true
    }
  if (!replaced && after && typeof messages[0]?.content === 'string')
    messages[0].content += '\n\n' + after
}
