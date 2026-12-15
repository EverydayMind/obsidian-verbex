import type { Review } from './planReview'
import type { NativeCall } from './readExecution'
import type { SessionGrantStore } from './sessionGrants'
import type { ResolvedTarget, SessionEditReceipt } from './sessionProtocol'

export type SessionApprovalRequest = {
  providerId: string
  providerName: string
  pluginVersion: string
  toolTitle: string
  path: string
  /** Whether a person can see the document right now. Unknown when the provider cannot tell. */
  plan?: Review
  revision?: number
  visible?: boolean
}
export type SessionApprovalHandler = (
  request: SessionApprovalRequest,
  signal?: AbortSignal,
) => Promise<'allow' | 'reject'>

export type SessionCall = NativeCall & {
  providerName: string
  hostPlan?: {
    observationId: string
    matches?: (sessionId: string, revision: number) => boolean
    receive: (data: unknown, receipt: SessionEditReceipt) => void
  }
  grants: SessionGrantStore
  approve?: SessionApprovalHandler
  resolveTimeoutMs?: number
}

export function matchesHostTarget(
  call: SessionCall,
  target: Extract<ResolvedTarget, { kind: 'existing' }>,
  path: string,
) {
  return (
    path === target.document.path &&
    (!call.hostPlan ||
      (call.args.path === path &&
        call.hostPlan.matches?.(target.document.sessionId, target.revision) !==
          false))
  )
}
