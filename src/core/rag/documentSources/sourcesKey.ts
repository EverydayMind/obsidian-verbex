import type { App } from 'obsidian'

import { resolveExtractionSource } from './extractionSources'

/**
 * Changes when the text source of a document type changes. Approving,
 * revoking or updating an extraction provider does that without a
 * providers-changed event, and the old extractor's projections become stale.
 */
export function extractionSourcesKey(app: App): string {
  return JSON.stringify(
    ['hwp', 'hwpx', 'pdf'].map((type) => resolveExtractionSource(app, type)),
  )
}
