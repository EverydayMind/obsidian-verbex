import { t } from '../../i18n'

import type { CommitApprovalRequest } from './commitApproval'
import type { CommitCall } from './commitCall'
import type { CommitPreparation } from './commitProtocol'

export function hostApprovalNotes(
  { approvalFacts, replaceOutput }: CommitCall,
  preparation: CommitPreparation,
): Pick<CommitApprovalRequest, 'hostNotes' | 'replacesOwnOutput'> {
  const own = replaceOutput ? { replacesOwnOutput: true as const } : {}
  try {
    const hostNotes = approvalFacts?.(preparation) ?? []
    return hostNotes.length ? { ...own, hostNotes } : own
  } catch {
    const unknown = t('ui.CommitApprovalModal.hostFactsUnavailable')
    return { ...own, hostNotes: [unknown] }
  }
}
