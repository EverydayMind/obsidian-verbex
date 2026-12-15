import { checkpointInput } from '../checkpoint/CheckpointManager'
import { issueApplyPermit } from '../security/promptInjectionBoundary'
import { uuidv4 } from '../utils/uuid'
import type { ChangeApproval, ProposedChange } from '../verbex/types'

import { applyTracked } from './recordAppliedChange'
import { renameDestinationConflict } from './renameDestination'
import type { ChangeOutcome, StepExecutorDeps } from './StepExecutor'

/** The approved composite write set shares a checkpoint and a one-shot permit. */
export async function applyComposite(
  deps: StepExecutorDeps,
  runId: string,
  change: ProposedChange,
  requiresCheckpoint: boolean,
  approval: ChangeApproval,
  signal?: AbortSignal,
): Promise<ChangeOutcome> {
  const composite = change.composite
  const applier = deps.compositeApplier
  if (!composite || !applier)
    return {
      change,
      status: 'apply_failed',
      approval,
      error: 'No composite applier is configured.',
    }
  if (approval.rejectedHunks.length > 0)
    return {
      change,
      status: 'rejected',
      approval,
      reason: 'Whole-change approval required; partial approval rejected.',
    }
  const conflict = async () => {
    for (const entry of composite.entries) {
      const path = entry.originalPath ?? entry.path
      const current = await deps.applier.readCurrent(path)
      if (
        current?.replace(/\r\n/g, '\n') === entry.before?.replace(/\r\n/g, '\n')
      ) {
        const taken = await renameDestinationConflict(
          (target) => deps.applier.readCurrent(target),
          entry,
        )
        if (taken) return taken
        continue
      }
      return entry.before === null
        ? `Conflict: "${path}" now exists but the change assumed a new file; not overwriting.`
        : current === null
          ? `Conflict: "${path}" was removed since the change was proposed.`
          : `Conflict: "${path}" was edited since the change was proposed; not overwriting to avoid losing that edit.`
    }
    return null
  }
  const early = await conflict()
  if (early) return { change, status: 'conflict', approval, reason: early }
  let checkpointId: string | undefined
  signal?.throwIfAborted()
  if (requiresCheckpoint) {
    try {
      const record = await deps.checkpoints.create(
        runId,
        composite.entries.map(checkpointInput),
        {
          trackApply: true,
          composite: true,
          batchId: `${runId}-composite-${Date.now()}-${uuidv4().slice(0, 8)}`,
        },
      )
      checkpointId = record.id
    } catch (error) {
      return {
        change,
        status: 'checkpoint_failed',
        approval,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }
  const late = await conflict()
  if (late)
    return { change, status: 'conflict', approval, checkpointId, reason: late }
  signal?.throwIfAborted()

  const result = await applyTracked(
    deps.checkpoints,
    (path) => deps.applier.readCurrent(path),
    runId,
    checkpointId,
    composite.entries.map((_entry, index) => index),
    async () => {
      signal?.throwIfAborted()
      const execution = await issueApplyPermit(change, runId)
      signal?.throwIfAborted()
      return applier.apply(change, execution, {
        runId,
        turnId: `apply-${change.id}`,
      })
    },
    composite.entries.map(({ before, after }) => ({ before, after })),
  )
  const base = {
    change,
    approval,
    checkpointId,
    ...(result.recoveryRecordFailed
      ? { recoveryRecordFailed: result.recoveryRecordFailed }
      : {}),
  }
  if (!result.ok) return { ...base, status: result.status, error: result.error }
  const report = result.value
  return {
    ...base,
    status: report.partial ? 'partially_applied' : 'applied',
    appliedContent: change.after,
    links: report.links,
    ...(report.notes.length ? { applyNotes: report.notes } : {}),
  }
}
