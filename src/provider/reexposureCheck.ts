import type { prepareAgentProviderTools } from './prepareAgentProviderTools'
import type { ExposureRefusal } from './toolExposureRefusal'

export type ReexposureResult =
  | { status: 'added' | 'already_exposed' }
  | {
      status: 'not_added'
      reason:
        | ExposureRefusal
        | 'budget_exceeded'
        | 'identity_changed'
        | 'definition_removed'
        | 'preparation_failed'
    }
export const failed = (
  reason: Extract<ReexposureResult, { status: 'not_added' }>['reason'],
): ReexposureResult => ({ status: 'not_added', reason })

type Prepared = Awaited<ReturnType<typeof prepareAgentProviderTools>>
export function reexposureProblem(
  current: Prepared,
  next: Prepared,
  name: string,
) {
  const snapshot = current.providerSnapshot
  if (!snapshot) return 'preparation_failed'
  if (next.reexposureBudgetExceeded) return 'budget_exceeded'
  if (!next.reexposed.includes(name)) return 'preparation_failed'
  if (
    next.reexposed.some(
      (added) =>
        !snapshot.nativeIdentities?.[added] ||
        snapshot.nativeIdentities[added] !==
          next.providerSnapshot?.nativeIdentities?.[added],
    )
  )
    return 'identity_changed'
  const kept = new Set(next.exposure.definitions.map((d) => d.function.name))
  if (current.exposure.definitions.some((d) => !kept.has(d.function.name)))
    return 'definition_removed'
  if (
    Object.entries(snapshot.nativeIdentities ?? {}).some(
      ([key, identity]) =>
        snapshot.toolNames.includes(key) &&
        next.providerSnapshot?.nativeIdentities?.[key] !== identity,
    )
  )
    return 'identity_changed'
}
