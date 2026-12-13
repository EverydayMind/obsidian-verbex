import type { ConvertedPreview } from '../../provider/interop/documentJobPreviewSchema'

import { fixedCopyReceipt } from './decompose/fixedCopy'
import type { ReadyData } from './jobTypes'
import {
  countSubstitutions,
  productionPreviewBlocks,
} from './productionPreviewBlocks'

export function compactProductionFacts(
  data: ReadyData,
  preview: ConvertedPreview,
  fingerprint: string,
) {
  const fixed = fixedCopyReceipt(data.fixedCopy, data.template)
  const blocks = productionPreviewBlocks(preview, fingerprint)
  return {
    fixed_region_copy:
      fixed.state === 'planned'
        ? {
            state: fixed.state,
            blocks: fixed.blocks,
            meta_slots: fixed.meta_slots,
          }
        : { state: fixed.state },
    blocks:
      blocks.basis === 'preview'
        ? {
            basis: blocks.basis,
            topLevel: blocks.topLevel,
            substituted: countSubstitutions(blocks.substituted),
          }
        : { basis: blocks.basis },
  }
}
