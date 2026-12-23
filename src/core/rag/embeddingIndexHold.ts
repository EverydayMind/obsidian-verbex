import type { EmbeddingErrorKind } from '../../database/modules/vector/VectorManager'
import { VerbexSettings } from '../../settings/schema/setting.types'
import { dataEqual } from '../../utils/dataEqual'

export function embeddingSettingsChanged(
  a: VerbexSettings,
  b: VerbexSettings,
): boolean {
  return (
    !dataEqual(a.providers, b.providers) ||
    a.embeddingModelId !== b.embeddingModelId ||
    !dataEqual(a.embeddingModels, b.embeddingModels) ||
    a.verbex.search.mode !== b.verbex.search.mode
  )
}

export function shouldHoldEmbeddingIndex(kind: EmbeddingErrorKind): boolean {
  return (
    kind === 'runtime_missing' ||
    kind === 'runtime_failed' ||
    kind === 'configuration' ||
    kind === 'authentication'
  )
}

const BASE_RETRY_DELAY_MS = 10_000
const MAX_RETRY_DELAY_MS = 600_000

export class EmbeddingIndexRetry {
  private failures = 0
  private nextTryAt = 0
  private readonly reported = new Set<string>()

  fail(message: string, now: number): boolean {
    this.failures += 1
    const backoff = Math.min(
      BASE_RETRY_DELAY_MS * 2 ** Math.min(this.failures - 1, 10),
      MAX_RETRY_DELAY_MS,
    )
    this.nextTryAt = now + backoff
    const isNew = !this.reported.has(message)
    this.reported.add(message)
    return isNew
  }

  delay(now: number): number {
    if (this.failures === 0) return BASE_RETRY_DELAY_MS
    return Math.max(BASE_RETRY_DELAY_MS, this.nextTryAt - now)
  }

  reset(): void {
    this.failures = 0
    this.nextTryAt = 0
    this.reported.clear()
  }
}

export function initialSearchSettings(
  settings: VerbexSettings,
  raw: unknown,
  installed: boolean,
): VerbexSettings {
  if (raw != null || installed) return settings
  return {
    ...settings,
    verbex: {
      ...settings.verbex,
      search: { ...settings.verbex.search, mode: 'bm25' },
    },
  }
}
