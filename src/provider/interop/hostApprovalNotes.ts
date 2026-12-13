import { t } from '../../i18n'

import type { CommitCall } from './commitCall'
import type { CommitPreparation } from './commitProtocol'

export function hostApprovalNotes(
  approvalFacts: CommitCall['approvalFacts'],
  preparation: CommitPreparation,
): { hostNotes?: string[] } {
  if (!approvalFacts) return {}
  try {
    const hostNotes = approvalFacts(preparation)
    return hostNotes.length ? { hostNotes } : {}
  } catch {
    return { hostNotes: [t('ui.CommitApprovalModal.hostFactsUnavailable')] }
  }
}
