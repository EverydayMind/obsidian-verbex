import { type App, Notice } from 'obsidian'

import type { ChatGptPlanError } from '../../core/llm/chatgpt/chatGptErrors'
import { t } from '../../i18n'
import type VerbexPlugin from '../../main'
import { manageChatGptUsage } from '../../settings/chatGptPlanSettings'
import { ErrorModal } from '../modals/ErrorModal'
import { openEditProviderModal } from '../settings/modals/providerModalOpeners'

export function showChatGptPlanError(
  app: App,
  plugin: VerbexPlugin,
  error: ChatGptPlanError,
): void {
  let action
  switch (error.kind) {
    case 'usage_limit':
      action = {
        label: t('ui.chatgptPlan.manageUsage'),
        onClick: () => manageChatGptUsage(plugin.chatGptConnection),
      }
      break
    case 'not_connected':
    case 'plan_not_allowed':
    case 'token_rejected':
      action = {
        label: t('ui.chatgptPlan.openSettings'),
        onClick: () =>
          openEditProviderModal(
            app,
            plugin,
            plugin.settings.providers.find(
              ({ type }) => type === 'chatgpt',
            ) ?? { id: 'chatgpt', type: 'chatgpt' },
          ),
      }
      break
    default:
      new Notice(error.message)
      return
  }
  new ErrorModal(app, t('ui.chatgptPlan.title'), error.message, undefined, {
    action,
  }).open()
}
