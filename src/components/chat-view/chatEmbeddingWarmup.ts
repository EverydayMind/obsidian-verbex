import { LOCAL_E5_FP16_MODEL_ID } from '../../constants'
import { getActiveEmbeddingModelId } from '../../core/rag/embeddingIndexState'
import { isLocalE5Warm, warmLocalE5 } from '../../core/rag/localE5'
import type { VerbexSettings } from '../../settings/schema/setting.types'

export function shouldWarmChatEmbedding(
  settings: VerbexSettings,
  warm: boolean,
): boolean {
  const id = getActiveEmbeddingModelId(settings)
  return (
    !warm &&
    settings.verbex.search.mode !== 'bm25' &&
    settings.embeddingIndexState?.phase === 'ready' &&
    id === LOCAL_E5_FP16_MODEL_ID &&
    settings.embeddingModels.some(
      (model) => model.id === id && model.providerType === 'local',
    )
  )
}

export function warmChatEmbedding(settings: VerbexSettings): void {
  const device = settings.localEmbeddingDevice
  if (shouldWarmChatEmbedding(settings, isLocalE5Warm(device)))
    void warmLocalE5(device).catch(() => undefined)
}
