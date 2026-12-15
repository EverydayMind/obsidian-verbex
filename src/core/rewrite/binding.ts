import { canonicalDigest } from '../../security/promptInjectionBoundary'

import type { Job } from './journal'
import type { Paragraph, Snapshot } from './workingCopyAdapter'

const key = (p: Paragraph) => JSON.stringify(p.address)
const table = (p: Paragraph) => p.address.tableNth

export async function evidence(rows: Paragraph[]) {
  const hashes = await Promise.all(rows.map((p) => canonicalDigest(p.text)))
  const groups = new Map<number, string[]>(),
    seen = new Set<string>()
  for (const p of rows) {
    const address = key(p)
    if (seen.has(address)) throw new Error('duplicate_address')
    seen.add(address)
    const id = table(p)
    if (id === undefined) continue
    const group = groups.get(id) ?? []
    group.push(address)
    groups.set(id, group)
  }
  const tables = new Map<number, string>()
  for (const [id, group] of groups) tables.set(id, await canonicalDigest(group))
  return rows.map((p, i) => ({
    previous: hashes[i - 1],
    next: hashes[i + 1],
    table: tables.get(table(p) ?? -1),
  }))
}

export function confirmed(job: Job) {
  return new Set(
    job.batches.flatMap((b) =>
      b.status === 'receipt_confirmed' ? b.indices : [],
    ),
  )
}

export async function stale(job: Job, current: Snapshot, indices: number[]) {
  const base = job.snapshot,
    rows = current.paragraphs,
    proof = await evidence(rows)
  const applied = confirmed(job)
  const expected = [...job.evidence]
  for (const i of applied) {
    const hash = await canonicalDigest(job.rows[i].text)
    if (i > 0) expected[i - 1] = { ...expected[i - 1], next: hash }
    if (i + 1 < expected.length)
      expected[i + 1] = { ...expected[i + 1], previous: hash }
  }
  const receipts = job.batches.filter((b) => b.status === 'receipt_confirmed')
  const revision = receipts.at(-1)?.receipt?.revisionAfter ?? base.revision
  const changed =
    current.revision !== revision ||
    (!receipts.length && base.documentEpoch !== current.documentEpoch)
  const counts = new Map<string, number>()
  if (changed)
    for (const p of rows) counts.set(p.text, (counts.get(p.text) ?? 0) + 1)
  return indices.filter((i) => {
    const p = base.paragraphs[i],
      q = rows[i]
    return (
      base.sessionId !== current.sessionId ||
      base.providerId !== current.providerId ||
      base.path !== current.path ||
      !q ||
      JSON.stringify(p) !== JSON.stringify(q) ||
      JSON.stringify(proof[i]) !== JSON.stringify(expected[i]) ||
      (changed && (counts.get(p.text) ?? 0) > 1)
    )
  })
}
