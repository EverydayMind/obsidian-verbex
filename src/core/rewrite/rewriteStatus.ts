import type { Job, Row } from './journal'
import { idOf } from './slices'

export function numericChanges(row: Row) {
  const n = row.facts?.numbers
  return !!(
    n &&
    (n.removed.length || n.added.length || n.same_value_different_text.length)
  )
}
export function stateOf(job: Job) {
  const last = job.batches.at(-1)
  if (last?.status === 'unknown') return 'unknown'
  if (
    last?.status === 'not_applied' &&
    last.issues !== 'interrupted' &&
    last.issues !== 'declined'
  )
    return 'not_applied'
  return job.run?.status === 'running' || !job.run
    ? 'interrupted'
    : job.run.status
}
export function canResume(job: Job) {
  const status = stateOf(job)
  return status === 'not_applied'
    ? job.batches.at(-1)?.issues === 'declined'
    : !['completed', 'partial', 'declined', 'cancelled', 'unknown'].includes(
        status,
      )
}
export function rewriteStatus(job: Job, running = false) {
  const states = {
    not_sent: 0,
    sent: 0,
    proposed: 0,
    no_proposal: 0,
    unresolved: 0,
    oversize: 0,
    excluded: 0,
  }
  const excluded = {
    outline: 0,
    protected: 0,
    formatting_not_preserved: 0,
    oversize: 0,
    empty: 0,
    out_of_scope: 0,
  }
  const batches = {
    planned: 0,
    receipt_confirmed: 0,
    unknown: 0,
    not_applied: 0,
  }
  let applied = 0,
    stale = 0,
    numeric = 0
  for (const row of job.rows) {
    states[row.status]++
    if (row.reason) excluded[row.reason]++
    if (row.stale) stale++
    if (numericChanges(row)) numeric++
  }
  for (const b of job.batches) {
    batches[b.status]++
    if (b.status === 'receipt_confirmed') applied += b.indices.length
  }
  const unresolved = job.slices.flatMap((s, i) =>
    s.indices.flatMap((k) =>
      job.rows[k].status === 'unresolved'
        ? [{ id: idOf(k), attempts: job.attempts[i] }]
        : [],
    ),
  )
  return {
    job_id: job.id,
    status: running ? 'running' : stateOf(job),
    states,
    excluded,
    targets: job.slices.reduce((n, s) => n + s.indices.length, 0),
    slices: job.slices.length,
    completed_slices: job.slices.filter((s) =>
      s.indices.every(
        (i) =>
          job.rows[i].stale === true ||
          !['sent', 'not_sent'].includes(job.rows[i].status),
      ),
    ).length,
    expected_calls: job.slices.length,
    calls: job.calls,
    limits: { calls: job.run?.calls, minutes: job.run?.minutes },
    elapsed_ms: job.run?.elapsed,
    retries: job.attempts.filter((a) => a.length > 1).length,
    truncated: job.attempts.flat().filter((a) => a === 'truncated').length,
    numeric_proposals: numeric,
    batches,
    batch_states: job.batches.map((b) => b.status),
    applied,
    stale,
    unresolved,
    atomicity: job.atomicity,
    resumable: !running && canResume(job),
  }
}
