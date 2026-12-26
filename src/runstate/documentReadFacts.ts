import type { DocumentReadFact } from '../core/large-document/documentReadProgress'
import type { AgentToolOutcome } from '../core/llm/toolOutcome'

import { formatDocumentReadSummaries } from './formatDocumentReadSummaries'
import type { TurnRecord } from './turnLedger'
import { unobservedOwnWrites } from './unobservedOwnWrites'

/** Merge only retained, delivered ranges of the same provider/source/revision/scope. */
export function documentReadSummaries(
  turns: readonly TurnRecord[],
  audience: 'model' | 'ui' = 'model',
): string[] {
  const excluded = audience === 'ui' ? unobservedOwnWrites(turns) : new Set()
  const groups = new Map<
    string,
    {
      fact: DocumentReadFact
      spans: [number, number][]
      lastUnavailable: boolean
    }
  >()
  for (const turn of turns) {
    if (turn.documentReadsDropped) groups.clear()
    for (const fact of turn.documentReads ?? []) {
      if (excluded.has(fact)) continue
      if (fact.state === 'invalidated') {
        const target = fact.path.normalize('NFC').toLowerCase()
        for (const [path, group] of groups)
          if (path.normalize('NFC').toLowerCase() === target)
            groups.set(path, {
              ...group,
              fact: { ...fact, path },
              spans: [],
              lastUnavailable: false,
            })
      }
      const old = groups.get(fact.path)
      const page = fact.page
      const same =
        page &&
        old?.fact.page &&
        fact.provider === old.fact.provider &&
        page.identity === old.fact.page.identity &&
        page.total === old.fact.page.total &&
        page.unit === old.fact.page.unit &&
        page.scope === old.fact.page.scope
      // A failed delivery adds nothing but does not erase ranges already delivered.
      if (fact.state === 'unavailable' && old && (!page || same)) {
        old.lastUnavailable = true
        continue
      }
      const spans: [number, number][] =
        same && old.fact.state === 'page' && fact.state === 'page'
          ? old.spans
          : []
      if (fact.state === 'page' && page?.contentComplete && page.total > 0)
        spans.push([page.from, page.to])
      groups.set(fact.path, {
        fact,
        spans,
        lastUnavailable: fact.state === 'unavailable',
      })
    }
  }
  return formatDocumentReadSummaries(groups, audience)
}

export function recordDocumentRead(
  record: TurnRecord,
  fact: DocumentReadFact,
): void {
  const reads = (record.documentReads ??= [])
  reads.push(fact)
  if (reads.length > 256) {
    reads.shift()
    record.documentReadsDropped = true
  }
}

export function recordOutcomeRead(
  record: TurnRecord,
  outcome: AgentToolOutcome,
  path?: string,
): void {
  if (outcome.privateTranscript) return
  if (outcome.documentRead) recordDocumentRead(record, outcome.documentRead)
  if (outcome.invalidatedReadTarget)
    recordDocumentRead(record, {
      path: outcome.invalidatedReadTarget,
      state: 'invalidated',
      invalidatedBy: 'external',
    })
  const paths = outcome.commit
    ? outcome.commit.entries
        .filter((entry) =>
          ['written', 'unknown', 'pending'].includes(entry.state),
        )
        .map((entry) => entry.path)
    : outcome.mutation !== 'none' && path
      ? [path]
      : []
  for (const path of paths)
    recordDocumentRead(record, {
      path,
      state: 'invalidated',
      invalidatedBy: 'own_write',
    })
}
