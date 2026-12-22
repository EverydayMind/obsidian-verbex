import { type App, requestUrl } from 'obsidian'

import { ChatGptConnection } from '../core/llm/chatgpt/ChatGptConnection'
import { ChatGptPlanError } from '../core/llm/chatgpt/chatGptErrors'
import {
  type ModelDiscoveryCache,
  invalidateModelDiscoveryCache,
} from '../core/llm/modelDiscovery'

import { providerSecretStore } from './providerSecrets'
import type { VerbexSettings } from './schema/setting.types'

export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage'

export function createChatGptConnection(app: App): ChatGptConnection {
  const store = providerSecretStore(app)
  return new ChatGptConnection({
    secrets: store ?? {
      get: () => null,
      set: () => {
        throw new ChatGptPlanError('sign_in_failed')
      },
    },
    request: async ({ url, method, form }) => {
      try {
        const { status, text } = await requestUrl({
          url,
          method,
          throw: false,
          ...(method === 'POST' && {
            contentType: 'application/x-www-form-urlencoded',
            body: new URLSearchParams(form).toString(),
          }),
        })
        return { status, text }
      } catch {
        throw new ChatGptPlanError('temporarily_unavailable')
      }
    },
    openBrowser: (url) => {
      window.open(url, '_blank', 'noopener')
    },
  })
}

export function ensureChatGptProvider(
  settings: VerbexSettings,
): VerbexSettings {
  if (settings.providers.some(({ type }) => type === 'chatgpt')) return settings
  const used = new Set(settings.providers.map(({ id }) => id))
  let id = 'chatgpt'
  for (let suffix = 2; used.has(id); suffix++) id = `chatgpt-${suffix}`
  return {
    ...settings,
    providers: [...settings.providers, { id, type: 'chatgpt' }],
  }
}

export function manageChatGptUsage(
  connection: Pick<ChatGptConnection, 'releaseHold'>,
): void {
  connection.releaseHold()
  window.open(CHATGPT_USAGE_URL, '_blank', 'noopener')
}

export function publishChatGptPlanSettings(
  settings: VerbexSettings,
  cache: ModelDiscoveryCache,
  listeners: readonly ((settings: VerbexSettings) => void)[],
): void {
  for (const provider of settings.providers) {
    if (provider.type === 'chatgpt')
      invalidateModelDiscoveryCache(cache, provider.id)
  }
  const snapshot = { ...settings }
  listeners.forEach((listener) => listener(snapshot))
}
