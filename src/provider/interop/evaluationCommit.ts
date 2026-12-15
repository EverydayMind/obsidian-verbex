import { executeCommitTool } from './commitExecution'
import { validateDocumentJobArgs } from './documentJobArgs'
import { internalCommitCall } from './internalCommitCall'
import type { NativeProviderHost } from './NativeProviderHost'

export async function evaluationCommit(
  native: NativeProviderHost,
  providerId: string,
  jobId: string,
  path: string,
  template: string | undefined,
  signal: AbortSignal,
  ready: () => boolean,
) {
  const host = native.hostContext(),
    options = native.options
  const toolName = template === undefined ? 'save_document' : 'create_document'
  const found = host.getActiveDiscovered(providerId)
  const tool = found?.descriptor?.tools.find(
    (t) => t.effect === 'commit' && t.name === toolName,
  )
  const runtime = options.commitRuntime
  if (!found || !tool || !runtime || !ready()) return 'failed'
  const { args, problem } = validateDocumentJobArgs(
    template === undefined ? { path } : { path, template },
    tool,
  )
  if (problem) return 'failed'
  const call = await internalCommitCall(
    host,
    options,
    {
      providerId,
      toolName,
      expectedPolicyRevision: options.commitPolicy?.().revision ?? 0,
      context: {
        conversationId: jobId,
        runId: jobId,
        turnId: crypto.randomUUID(),
        signal,
      },
    },
    { found, tool, runtime, args },
    ready,
  ).catch(() => undefined)
  if (!call) return 'failed'
  const result = await executeCommitTool({
    ...call,
    async beforeCheckpoint(p) {
      if (
        !ready() ||
        p.destination !== path ||
        (template === undefined
          ? p.mode !== 'overwrite' || p.source?.path !== path
          : p.mode !== 'create' ||
            p.template?.path !== template ||
            p.writeSet.some(
              (e) => e.kind === 'file' && e.sha256Before !== null,
            ))
      )
        throw new Error('invalid_destination')
    },
  })
  if (result.status !== 'succeeded') return result.status
  if (
    template === undefined &&
    result.mutationResolution === 'resolved' &&
    !result.commit
  )
    return 'unchanged'
  return result.commit?.state === 'written' &&
    result.commit.destination === path
    ? 'written'
    : 'paused'
}
