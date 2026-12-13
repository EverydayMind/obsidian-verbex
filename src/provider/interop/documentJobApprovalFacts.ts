import { draftStructure } from '../../core/document-jobs/decompose/draftStructure'
import { fixedCopyReceipt } from '../../core/document-jobs/decompose/fixedCopy'
import type { ReadyData } from '../../core/document-jobs/jobTypes'
import {
  countSubstitutions,
  productionPreviewBlocks,
} from '../../core/document-jobs/productionPreviewBlocks'
import { t } from '../../i18n'

import type { CommitPreparation } from './commitProtocol'
import type { ConvertedPreview } from './documentJobPreviewSchema'

export function documentJobApprovalFacts(
  data: ReadyData,
  draftBytes: ArrayBuffer,
  preview: ConvertedPreview,
  preparation: CommitPreparation,
): string[] {
  const notes: string[] = []
  const fixed = fixedCopyReceipt(data.fixedCopy, data.template)
  if (
    fixed.state === 'unavailable' ||
    (data.template &&
      (preparation.template?.path !== data.template.path ||
        preparation.template.sha256 !== data.template.sha256))
  ) {
    notes.push(t('ui.CommitApprovalModal.fixedCopyUnavailable'))
  } else if (fixed.blocks) {
    const excerpts = data.fixedCopy?.excerpts ?? []
    notes.push(
      t('ui.CommitApprovalModal.fixedCopyBlocks', { count: fixed.blocks }),
      // Quoted so sample text cannot read as a host statement.
      ...excerpts.map((text) => `“${text}”`),
    )
    const remaining = fixed.blocks - excerpts.length
    if (remaining)
      notes.push(
        t('ui.CommitApprovalModal.fixedCopyMore', { count: remaining }),
      )
    if (fixed.meta_slots)
      notes.push(
        t('ui.CommitApprovalModal.fixedCopyMetaSlots', {
          count: fixed.meta_slots,
        }),
      )
  }
  const structure = draftStructure(
    new TextDecoder().decode(draftBytes),
    data.draftContract,
  )
  for (const { key, count } of structure.draft_structure
    ?.headingKeysWithoutTemplate ?? [])
    notes.push(
      t('ui.CommitApprovalModal.headingStyleUnavailable', { key, count }),
    )
  const blocks = productionPreviewBlocks(
    preview,
    preparation.report.conversionFingerprint,
  )
  const substituted =
    blocks.basis === 'preview' ? countSubstitutions(blocks.substituted) : 0
  if (blocks.basis !== 'preview')
    notes.push(t('ui.CommitApprovalModal.previewMismatch'))
  else if (substituted)
    notes.push(
      t('ui.CommitApprovalModal.previewSubstitutions', { count: substituted }),
    )
  return notes
}
