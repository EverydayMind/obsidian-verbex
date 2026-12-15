import { canonicalDigest } from '../../security/promptInjectionBoundary'

import type { CommitCall } from './commitCall'
import { commitAllowed } from './commitPolicy'
import type { HostContext } from './editorActions'
import {
  authorizeDocumentJobDispatch,
  authorizeHostCommitDispatch,
} from './hostCommitDispatch'
import type { prepareHostInternalCommit } from './hostInternalCommitPreflight'
import type { InternalCommitInput } from './hostInternalCommitTypes'
import type { NativeHostOptions } from './hostOptions'
import { nativeToolName } from './protocol'

/** Shared dispatch permit and pinned execution context for host-owned commits. */
export async function internalCommitCall(
  host: HostContext,
  options: NativeHostOptions,
  input: Pick<InternalCommitInput, 'context' | 'expectedPolicyRevision'> & {
    providerId: string
    toolName: string
  },
  {
    found,
    tool,
    runtime,
    args,
  }: Pick<
    Awaited<ReturnType<typeof prepareHostInternalCommit>>,
    'found' | 'tool' | 'runtime' | 'args'
  >,
  ready: () => boolean,
  documentReadiness?: Parameters<typeof authorizeDocumentJobDispatch>[1],
): Promise<CommitCall> {
  const { providerId, toolName, context } = input
  const current = () => {
    const latest = host.getActiveDiscovered(providerId)
    return (
      !context.signal?.aborted &&
      !!latest &&
      latest.handle.provider === found.handle.provider &&
      latest.digest === found.digest &&
      latest.generation === found.generation &&
      ready() &&
      host.isCurrent(providerId, toolName) &&
      commitAllowed(options, found, tool, input.expectedPolicyRevision)
    )
  }
  const name = nativeToolName(providerId, toolName)
  const dispatch = async () =>
    authorizeHostCommitDispatch({
      name,
      args,
      providerId,
      current,
      busy: host.busy,
      providerIdentity: {
        serverConfigHash: found.digest,
        connectionGeneration: found.generation,
        toolSchemaHash: await canonicalDigest(tool.inputSchema),
      },
      runId: context.runId,
      turnId: context.turnId,
    })
  if (documentReadiness)
    await authorizeDocumentJobDispatch(dispatch, documentReadiness)
  else await dispatch()

  return {
    app: host.app,
    busy: host.busy,
    selfId: host.selfId,
    vaultPath: host.vaultPath,
    name,
    tool,
    handle: found.handle,
    digest: found.digest,
    generation: found.generation,
    args,
    ctx: context,
    current,
    providerName: found.descriptor?.provider.name ?? providerId,
    runtime,
    reportFault: () => host.reportProviderFault?.(found.handle),
    assertOwnership: (path, ownershipOptions) =>
      options.assertOwnership?.(path, providerId, ownershipOptions) ??
      Promise.resolve(),
    callTimeoutMs: host.callTimeoutMs,
    resolveTimeoutMs: host.resolveTimeoutMs,
  }
}
