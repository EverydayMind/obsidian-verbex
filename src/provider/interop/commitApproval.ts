import type { CommitPreparation } from './commitProtocol'

export type CommitApprovalRequest = {
  providerId: string
  providerName: string
  pluginVersion: string
  toolTitle: string
  mode: CommitPreparation['mode']
  source?: string
  template?: string
  destination: string
  writeSet: {
    path: string
    kind: 'file' | 'folder'
    op: 'modify' | 'create'
    sizeBytes?: number
  }[]
  /** Provider-reported wording. Shown as the provider's statement, not as a host fact. */
  internalWrites: string[]
  notes: string[]
  hostNotes?: string[]
  /** The host checked that this replaces an earlier output of the same job, unchanged since. */
  replacesOwnOutput?: true
  expiresAt: string
}
export type CommitApprovalHandler = (
  request: CommitApprovalRequest,
  signal?: AbortSignal,
) => Promise<'allow' | 'reject'>
