import type { CommitRuntime } from './commitPrepare'
import type { CommitPreparation } from './commitProtocol'
import type { NativeCall } from './readExecution'

export type CommitCall = NativeCall & {
  providerName: string
  runtime?: CommitRuntime
  resolveTimeoutMs?: number
  /** Host-internal only; never derived from model tool arguments. */
  hostOutputAnchorLeaseId?: string
  /** Host-only observation after approval and before checkpoint/write. */
  onPrepared?: (
    preparation: Pick<
      CommitPreparation,
      'preparationId' | 'report' | 'destination' | 'mode' | 'writeSet'
    >,
  ) => void
  /** Host-only: an earlier output of the same job that still holds these bytes and may be replaced. */
  replaceOutput?: { sha256: string }
  /** Host-only check before a person is asked; throwing ends the save. */
  acceptPreparation?: (preparation: CommitPreparation) => void
  /** Host-only final guard after approval and before the durable checkpoint. */
  beforeCheckpoint?: (preparation: CommitPreparation) => Promise<void>
  /** Host-only text, scoped to this approval request. */
  approvalFacts?: (preparation: CommitPreparation) => string[]
}
