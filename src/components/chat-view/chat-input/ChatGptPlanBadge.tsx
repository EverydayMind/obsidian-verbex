import { usePlugin } from '../../../contexts/plugin-context'
import { useSettings } from '../../../contexts/settings-context'
import { chatGptPlanReady } from '../../../core/llm/chatgpt/chatGptAccess'
import { selectedChatProvider } from '../../../core/llm/readinessAction'
import { t } from '../../../i18n'
import { manageChatGptUsage } from '../../../settings/chatGptPlanSettings'

export function ChatGptPlanBadge() {
  const { settings } = useSettings()
  const plugin = usePlugin()
  if (selectedChatProvider(settings)?.type !== 'chatgpt' || !chatGptPlanReady())
    return null

  return (
    <div className="verbex-chatgpt-plan-badge">
      <span>{t('ui.chatgptPlan.using')}</span>
      <button
        type="button"
        onClick={() => manageChatGptUsage(plugin.chatGptConnection)}
      >
        {t('ui.chatgptPlan.manageUsage')}
      </button>
    </div>
  )
}
