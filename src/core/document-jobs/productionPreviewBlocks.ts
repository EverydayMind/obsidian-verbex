import type { ConvertedPreview } from '../../provider/interop/documentJobPreviewSchema'

type Substitutions = ConvertedPreview['blocks']['substituted']
type PreviewBlocks =
  | { basis: 'preview'; topLevel: number; substituted: Substitutions }
  | { basis: 'unavailable'; reason: 'preview_mismatch' }

export function productionPreviewBlocks(
  preview: ConvertedPreview,
  fingerprint: unknown,
): PreviewBlocks {
  return fingerprint === preview.conversionFingerprint
    ? {
        basis: 'preview',
        topLevel: preview.blocks.topLevel,
        substituted: preview.blocks.substituted,
      }
    : { basis: 'unavailable', reason: 'preview_mismatch' }
}

export function countSubstitutions(blocks: Substitutions): number {
  return blocks.reduce((total, entry) => total + entry.count, 0)
}
