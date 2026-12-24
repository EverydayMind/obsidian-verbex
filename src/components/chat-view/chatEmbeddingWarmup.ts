import { LOCAL_E5_FP16_MODEL_ID } from '../../constants'
import { getActiveEmbeddingModelId } from '../../core/rag/embeddingIndexState'
import { isLocalE5Warm, warmLocalE5 } from '../../core/rag/localE5'
import type { RAGEngine } from '../../core/rag/ragEngine'
import type { VerbexSettings } from '../../settings/schema/setting.types'

export function shouldWarmChatEmbedding(
  settings: VerbexSettings,
  warm: boolean,
): boolean {
  if (warm || settings.verbex.search.mode === 'bm25') return false
  if (settings.embeddingIndexState?.phase !== 'ready') return false
  const id = getActiveEmbeddingModelId(settings)
  if (id !== LOCAL_E5_FP16_MODEL_ID) return false
  return settings.embeddingModels.some(
    (model) => model.id === id && model.providerType === 'local',
  )
}

export function warmChatEmbedding(
  settings: VerbexSettings,
  engine: RAGEngine | null,
): void {
  if (settings.verbex.search.mode !== 'bm25') engine?.preloadIndexes()
  const device = settings.localEmbeddingDevice
  if (shouldWarmChatEmbedding(settings, isLocalE5Warm(device)))
    void warmLocalE5(device).catch(() => undefined)
}
