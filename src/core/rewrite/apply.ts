import type { SessionApprovalHandler } from '../../provider/interop/sessionCall'

import { confirmed, stale } from './binding'
import type { Batch, Job, RewriteJournal } from './journal'
import { idOf } from './slices'
import type { Snapshot, WorkingCopy } from './workingCopyAdapter'

function operation(job: Job, i: number) {
  const { address, text } = job.snapshot.paragraphs[i]
  const { section, paragraph, cellPath } = address
  const proposal = job.rows[i]
  if (proposal.status !== 'proposed' || proposal.text === undefined)
    throw new Error('missing_proposal')
  return {
    id: idOf(i),
    op: 'set_paragraph',
    at: {
      section,
      paragraph,
      ...(cellPath?.length ? { cell_path: cellPath } : {}),
      expected_text: text,
    },
    text: proposal.text,
  }
}
// Reserve envelope and location space on each page. Provider page sizes are checked again on resolve.

export function group(job: Job, pending: number[]) {
  const indices: number[] = []
  let pages = 1,
    size = 0
  for (const i of pending.slice(0, 20)) {
    const op = operation(job, i)
    const cost = JSON.stringify(op).length + 512
    if (size + cost > 10000) {
      if (++pages > 3 || cost > 10000) break
      size = 0
    }
    indices.push(i)
    size += cost
  }
  return indices
}
export type Review = (job: Job, stale: number[]) => Promise<string[]>
export type ApplyPorts = {
  copy: WorkingCopy
  review: Review
  approvePlan: SessionApprovalHandler
  journal: RewriteJournal
  batch?: (index: number, total: number) => void
}

export async function rebind(
  p: ApplyPorts,
  job: Job,
  current: Snapshot,
  indices: number[],
) {
  if (!indices.length) return
  const invalid = await stale(job, current, indices)
  if (invalid.length) {
    await p.journal.record(job, { kind: 'stale', indices: invalid })
    await p.review(structuredClone(job), invalid)
  }
}

export async function applyBatches(
  p: ApplyPorts,
  job: Job,
  signal: AbortSignal,
) {
  const { journal, copy } = p
  const done = confirmed(job)
  let pending = (job.accepted ?? []).filter(
    (i) => !done.has(i) && !job.rows[i].stale,
  )
  let completed = job.batches.filter(
    (b) => b.status === 'receipt_confirmed',
  ).length
  function countRemaining() {
    let countBatches = 0
    for (let at = 0; at < pending.length; ) {
      const count = group(job, pending.slice(at, at + 20)).length
      if (!count) break
      countBatches++
      at += count
    }
    return countBatches
  }
  let total = completed + countRemaining()
  while (pending.length) {
    signal.throwIfAborted()
    const current = await copy.list(
      job.input.path,
      signal,
      job.snapshot.providerId,
    )
    signal.throwIfAborted()
    await rebind(p, job, current, pending)
    const previous = pending.length
    pending = pending.filter((i) => !job.rows[i].stale)
    if (previous !== pending.length) total = completed + countRemaining()
    if (!pending.length) break
    const indices = group(job, pending)
    const index = job.batches.length
    const record = (batch: Batch) =>
      journal.record(job, { kind: 'batch', index, batch })
    const revision = current.revision
    if (!indices.length) {
      await record({
        indices: [pending[0]],
        revision,
        status: 'not_applied',
        issues: 'page_limit',
      })
      return 'not_applied'
    }
    p.batch?.(completed + 1, total)
    const ops = indices.map((i) => operation(job, i))
    signal.throwIfAborted()
    let batch: Batch = { indices, revision, status: 'planned' }
    const plan = await copy.resolve(
      current,
      job.id,
      ops,
      signal,
      async (request, s) => {
        const review = request.plan
        if (
          signal.aborted ||
          !review ||
          request.revision !== revision ||
          review.plan_id !== batch.planId ||
          review.planDigest !== batch.digest ||
          review.operations.length !== ops.length ||
          !review.operations.every(
            (o, i) =>
              o.id === ops[i].id &&
              o.op === 'set_paragraph' &&
              o.before?.length === 1 &&
              o.before[0].text === ops[i].at.expected_text &&
              o.after?.texts?.length === 1 &&
              o.after.texts[0] === ops[i].text,
          )
        )
          return 'reject'
        const decision = await p.approvePlan(request, s)
        if (decision === 'reject') batch = { ...batch, issues: 'declined' }
        if (decision === 'allow' && !signal.aborted) {
          batch = { ...batch, approved: true, status: 'unknown' }
          await record(batch)
          return signal.aborted ? 'reject' : 'allow'
        }
        return 'reject'
      },
    )
    if (plan.status !== 'resolved' || !plan.planDigest) {
      await record({
        ...batch,
        status: 'not_applied',
        issues:
          plan.status === 'resolved'
            ? 'missing_digest'
            : (plan.issues ?? plan.status),
      })
      return 'not_applied'
    }
    batch = {
      ...batch,
      planId: plan.planId,
      digest: plan.planDigest,
    }
    await record(batch)
    signal.throwIfAborted()
    const result = await plan.apply().catch(() => undefined)
    if (
      result?.status === 'applied' &&
      batch.approved &&
      result.receipt?.revisionBefore === revision &&
      result.receipt.sessionId === current.sessionId &&
      result.receipt.revisionAfter === result.revision
    ) {
      await record({
        ...batch,
        status: 'receipt_confirmed',
        receipt: result.receipt,
      })
      completed++
      pending = pending.slice(indices.length)
    } else {
      const status =
        batch.approved && result?.status !== 'rejected'
          ? 'unknown'
          : 'not_applied'
      await record({
        ...batch,
        status,
        ...(signal.aborted && !batch.approved ? { issues: 'interrupted' } : {}),
      })
      return status
    }
  }
  return job.rows.some((r) => r.stale === true || r.status === 'unresolved')
    ? 'partial'
    : 'completed'
}
