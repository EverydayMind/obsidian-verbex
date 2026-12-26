import { commitTurnFacts } from '../../runstate/commitTurnFacts'

import { executeCommitTool } from './commitExecution'
import { assertPreparedDerivation } from './documentJobIdentity'
import { assessDocumentJobReadiness } from './documentJobReadiness'
import type { HostContext } from './editorActions'
import { hostInternalAnchorFacts } from './hostInternalAnchorFacts'
import { prepareHostInternalCommit } from './hostInternalCommitPreflight'
import { HostCommitNotStarted } from './hostInternalCommitTypes'
import type {
  InternalCommitFacts,
  InternalCommitInput,
} from './hostInternalCommitTypes'
import type { NativeHostOptions } from './hostOptions'
import { internalCommitCall } from './internalCommitCall'

/** Host Job entry point. Never exposed as a model tool and never bypasses commit approval. */
export async function withHostInternalCommit<T>(
  host: HostContext,
  options: NativeHostOptions,
  input: InternalCommitInput,
  handleFacts: (facts: InternalCommitFacts) => Promise<T>,
): Promise<T> {
  const { toolName, context } = input
  const { binding, found, tool, runtime, capture, args } =
    await prepareHostInternalCommit(host, options, input)
  const readiness = () =>
    assessDocumentJobReadiness(host, options, binding, toolName)
  const call = await internalCommitCall(
    host,
    options,
    input,
    { found, tool, runtime, args },
    () => readiness().state === 'ready',
    readiness,
  )
  let lease: ReturnType<typeof capture.acquireHostLease>
  try {
    lease = capture.acquireHostLease(context.conversationId, context.runId)
  } catch {
    throw new HostCommitNotStarted('anchor_lease_unavailable')
  }
  try {
    let preparation: InternalCommitFacts['preparation']
    const outcome = await executeCommitTool({
      ...call,
      hostOutputAnchorLeaseId: lease.leaseId,
      replaceOutput: input.replaceOutput,
      acceptPreparation: input.acceptPreparation,
      beforeCheckpoint: input.beforeCheckpoint,
      approvalFacts: input.approvalFacts,
      onPrepared: (prepared) => {
        if (toolName === 'export_note')
          assertPreparedDerivation(args, prepared.report)
        preparation = prepared
      },
    })
    return await handleFacts({
      outcome,
      turnCommit: commitTurnFacts(outcome),
      ...(preparation ? { preparation } : {}),
      ...hostInternalAnchorFacts({
        host,
        runtime,
        capture,
        outcome,
        conversationId: context.conversationId,
        leaseId: lease.leaseId,
        signal: context.signal,
      }),
    })
  } finally {
    lease.release()
  }
}
