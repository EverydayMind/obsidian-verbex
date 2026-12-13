import { codePoints } from './markdownFacts'
import type { Model } from './types'

export type FixedCopy = {
  blocks: number
  metaSlots: number
  excerpts: string[]
  decompositionId: string
}

type Template = {
  state: 'as_saved' | 'modified' | 'absent'
  decompositionId?: string
}

export function measureFixedCopy(
  model: Pick<Model, 'fixedBlocks' | 'fixedRegions'>,
  decompositionId: string,
): FixedCopy {
  const replacements = model.fixedRegions.flatMap(
    (region) => region.replacements,
  )
  const refs = new Set(replacements.map((item) => item.paragraphRef))
  const excerpts: string[] = []
  for (const block of model.fixedBlocks) {
    if (
      refs.has(block.ref) ||
      block.cells.some((cell) =>
        cell.paragraphRefs.some((ref) => refs.has(ref)),
      )
    )
      continue
    const text = [block.text, ...block.cells.map((cell) => cell.text)]
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (text) excerpts.push(codePoints(text, 60))
    if (excerpts.length === 3) break
  }
  return {
    blocks: model.fixedBlocks.length,
    metaSlots: replacements.length,
    excerpts,
    decompositionId,
  }
}

export type FixedCopyUnavailable = {
  state: 'unavailable'
  reason:
    | 'analysis_unavailable'
    | 'template_modified'
    | 'template_absent'
    | 'decomposition_mismatch'
}

export function fixedCopyReceipt(
  copy?: FixedCopy,
  template?: Template,
):
  | FixedCopyUnavailable
  | {
      state: 'planned'
      blocks: number
      meta_slots: number
      retained_text: 'not_checked'
    } {
  if (template && template.state !== 'as_saved')
    return {
      state: 'unavailable',
      reason:
        template.state === 'modified' ? 'template_modified' : 'template_absent',
    }
  if (!copy) return { state: 'unavailable', reason: 'analysis_unavailable' }
  if (template && template.decompositionId !== copy.decompositionId)
    return { state: 'unavailable', reason: 'decomposition_mismatch' }
  return {
    state: 'planned',
    blocks: copy.blocks,
    meta_slots: copy.metaSlots,
    retained_text: 'not_checked',
  }
}
