import type { DocumentReadFact } from '../core/large-document/documentReadProgress'

import type { TurnRecord } from './turnLedger'

export function unobservedOwnWrites(
  turns: readonly TurnRecord[],
): Set<DocumentReadFact> {
  const reads = new Set<string>()
  const excluded = new Set<DocumentReadFact>()
  let dropped = false
  for (const turn of turns) {
    dropped ||= !!turn.documentReadsDropped
    for (const fact of turn.documentReads ?? []) {
      const path = fact.path.normalize('NFC').toLowerCase()
      if (fact.state !== 'invalidated') reads.add(path)
      else if (
        fact.invalidatedBy === 'own_write' &&
        !dropped &&
        !reads.has(path)
      )
        excluded.add(fact)
    }
  }
  return excluded
}
