import { ChatGptPlanError } from '../../../core/llm/chatgpt/chatGptErrors'
import type VerbexPlugin from '../../../main'
import { ensureChatGptProvider } from '../../../settings/chatGptPlanSettings'
import { openChatGptPlanNotice } from '../modals/ChatGptPlanNotice'

export async function saveChatGptProvider(plugin: VerbexPlugin) {
  const settings = ensureChatGptProvider(plugin.settings)
  const provider = settings.providers.find((entry) => entry.type === 'chatgpt')
  if (!provider) throw new ChatGptPlanError('request_failed')
  try {
    if (settings !== plugin.settings) await plugin.setSettings(settings)
  } catch {
    throw new ChatGptPlanError('request_failed')
  }
  return provider
}

export async function signInToChatGptPlan(
  plugin: VerbexPlugin,
  options?: Parameters<VerbexPlugin['chatGptConnection']['signIn']>[0],
) {
  const result = await plugin.chatGptConnection.signIn(options)
  if (result === 'connected' || result === 'plan_not_allowed') {
    await saveChatGptProvider(plugin)
    if (result === 'connected') openChatGptPlanNotice(plugin)
  }
  return result
}
