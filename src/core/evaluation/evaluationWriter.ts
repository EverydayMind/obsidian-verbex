import { commitAllowed } from '../../provider/interop/commitPolicy'
import { evaluationCommit } from '../../provider/interop/evaluationCommit'
import { resolveHostPlan } from '../../provider/interop/hostInternalSession'
import type { NativeProviderHost } from '../../provider/interop/NativeProviderHost'
import { nativeToolName } from '../../provider/interop/protocol'

import { inspectSheet } from './evaluationProviderPort'
import type { Operation } from './scoreSheetBinding'

const required = {
  inspect_table_cells: 'read',
  plan_edits: 'session',
  create_document: 'commit',
  save_document: 'commit',
}

export function writerStatus(native: NativeProviderHost) {
  const { options } = native,
    host = native.hostContext()
  const hidden = native.availability?.hidden()
  const eligible = native.getStatuses().filter(({ providerId }) => {
    const found = host.getActiveDiscovered(providerId)
    return (
      found &&
      Object.entries(required).every(
        ([name, effect]) =>
          host.isCurrent(providerId, name) &&
          !hidden?.has(nativeToolName(providerId, name)) &&
          found.descriptor?.tools.some(
            (t) => t.name === name && t.effect === effect,
          ),
      )
    )
  })
  if (eligible.length !== 1) return { reason: 'provider_unavailable' } as const
  const { providerId } = eligible[0]
  const found = host.getActiveDiscovered(providerId)
  if (!found) return { reason: 'provider_unavailable' } as const
  if (!options.sessionEffects) return { reason: 'session_disabled' } as const
  if (
    !options.commitRuntime ||
    !found.descriptor?.tools
      .filter((t) => ['create_document', 'save_document'].includes(t.name))
      .every((t) => commitAllowed(options, found, t))
  )
    return { reason: 'commit_disabled' } as const
  return { providerId, digest: found.digest } as const
}
export async function connectWriter(
  native: NativeProviderHost,
  jobId: string,
  signal: AbortSignal,
  valid: () => boolean,
) {
  const host = native.hostContext()
  await host.refresh(signal)
  signal.throwIfAborted()
  const status = writerStatus(native)
  if (!status.providerId) return status
  const { providerId, digest } = status
  const ready = () => {
    if (signal.aborted || !valid()) return false
    const latest = writerStatus(native)
    return latest.providerId === providerId && latest.digest === digest
  }
  return {
    providerId,
    ready,
    inspect: (path: string) => inspectSheet(native, path, signal, providerId),
    commit: (path: string, template?: string) =>
      evaluationCommit(
        native,
        providerId,
        jobId,
        path,
        template,
        signal,
        ready,
      ),
    resolve: (path: string, operations: Operation[]) =>
      resolveHostPlan(
        native,
        providerId,
        jobId,
        path,
        operations,
        signal,
        ready,
      ),
  }
}
export type Writer = Extract<
  Awaited<ReturnType<typeof connectWriter>>,
  { ready: unknown }
>
