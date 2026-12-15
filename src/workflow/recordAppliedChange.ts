import type {
  CheckpointManager,
  CheckpointTarget,
} from '../checkpoint/CheckpointManager'
import type { ApplyExpectation } from '../checkpoint/observedApply'
import { issueApplyPermit } from '../security/promptInjectionBoundary'
import { sha256Hex } from '../utils/hash'
import { isAbortError } from '../utils/llm/retry'
import type { ProposedChange } from '../verbex/types'

import type { ChangeApplier } from './changeApplier'

type ApplyResult<T> = (
  | { ok: true; value: T }
  | { ok: false; status: 'checkpoint_failed' | 'apply_failed'; error: string }
) & { recoveryRecordFailed?: true }

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

export async function applyTracked<T>(
  checkpoints: CheckpointManager,
  readCurrent: ChangeApplier['readCurrent'],
  runId: string,
  checkpointId: string | undefined,
  targets: CheckpointTarget[],
  apply: () => Promise<T>,
  expected: readonly ApplyExpectation[],
  content?: string | null,
): Promise<ApplyResult<T>> {
  if (checkpointId) {
    try {
      await checkpoints.markApplyStarted(runId, checkpointId, targets)
    } catch (error) {
      return { ok: false, status: 'checkpoint_failed', error: message(error) }
    }
  }

  let result: ApplyResult<T>
  let cancelled: Error | undefined
  try {
    result = { ok: true, value: await apply() }
  } catch (error) {
    result = { ok: false, status: 'apply_failed', error: message(error) }
    if (
      isAbortError(error) ||
      (error instanceof DOMException && error.name === 'AbortError')
    )
      cancelled = error as Error
  }
  if (!checkpointId) {
    if (cancelled) throw cancelled
    return result
  }

  try {
    if (result.ok && content !== undefined) {
      await checkpoints.recordApplied(
        runId,
        checkpointId,
        targets[0],
        content === null ? null : await sha256Hex(content),
      )
    } else {
      await checkpoints.recordObservedApply(
        runId,
        checkpointId,
        targets,
        readCurrent,
        expected,
        result.ok,
      )
    }
  } catch {
    if (result.ok) result.recoveryRecordFailed = true
  }
  // Cancellation is recorded like any failed apply, then surfaced to the caller.
  if (cancelled) throw cancelled
  return result
}

export function applyAndRecord(
  applier: ChangeApplier,
  checkpoints: CheckpointManager,
  input: {
    runId: string
    checkpointId?: string
    change: ProposedChange
    content: string | null
    target?: CheckpointTarget
    signal?: AbortSignal
  },
): Promise<ApplyResult<void>> {
  const { runId, checkpointId, change, content, signal } = input
  signal?.throwIfAborted()
  return applyTracked(
    checkpoints,
    (path) => applier.readCurrent(path),
    runId,
    checkpointId,
    [input.target ?? change.path],
    async () => {
      signal?.throwIfAborted()
      const execution = await issueApplyPermit(
        { ...change, after: content },
        runId,
      )
      signal?.throwIfAborted()
      await applier.apply(change, content, execution, {
        runId,
        turnId: `apply-${change.id}`,
      })
    },
    [{ before: change.before, after: content }],
    content,
  )
}
