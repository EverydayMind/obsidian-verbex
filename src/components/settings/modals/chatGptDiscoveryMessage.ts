import type { ModelDiscoveryResult } from '../../../core/llm/modelDiscovery.types'
import { t } from '../../../i18n'

export function chatGptDiscoveryMessage(result: ModelDiscoveryResult): string {
  return result.safeErrorMessage ?? t('ui.chatgptPlan.errors.request_failed')
}
