import { PROVIDER_DEFAULT_BASE_URLS } from '../../constants'
import type { VerbexSettings } from '../../settings/schema/setting.types'

/** Where text goes when it is embedded, and the key consent is bound to. */
export type EmbeddingDestination = {
  key: string
  local: boolean
  /** Host or provider shown to the user; empty when text stays here. */
  label: string
}

function parseUrl(value: string | undefined): URL | null {
  try {
    return value?.trim() ? new URL(value.trim()) : null
  } catch {
    return null
  }
}

function isLoopback(url: URL): boolean {
  return /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(url.hostname)
}

/**
 * Ollama and LM Studio may run on another machine, and any provider's address
 * can change under the same model id, so the address decides, not the type.
 */
export function embeddingDestination(
  settings: VerbexSettings | undefined,
  modelId: string,
): EmbeddingDestination {
  const model = settings?.embeddingModels.find((item) => item.id === modelId)
  if (model?.providerType === 'local')
    return { key: modelId, local: true, label: '' }
  const provider = settings?.providers.find(
    (item) => item.id === model?.providerId,
  )
  const type = provider?.type ?? model?.providerType
  const url =
    parseUrl(provider?.baseUrl) ??
    parseUrl(type && PROVIDER_DEFAULT_BASE_URLS[type])
  return {
    // One host can pass text on to different services by path.
    key: `${modelId}|${url ? url.origin + url.pathname.replace(/\/+$/, '') : (type ?? '')}`,
    local: url !== null && isLoopback(url),
    label: url?.host ?? type ?? modelId,
  }
}
