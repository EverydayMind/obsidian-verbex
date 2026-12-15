import type { JsonObject } from '../../../provider/interop/protocol'

import { type Block, type DeriveStructure, type Model, RULES } from './types'

function counts(structure: DeriveStructure, blocks: Block[]) {
  const byRef = new Map(blocks.map((block) => [block.ref, block]))
  const checks = (text: string) => text.match(/[□■☐☑☒▢▣◻◼❑]/gu)?.length ?? 0
  let mergedTables = 0,
    checkChars = 0,
    pictures = 0
  // A truncated model can contain fallback blocks beyond the inspected prefix.
  for (const { ref, table, objects } of structure.blocks) {
    if (table?.cells.some((cell) => cell.rowSpan > 1 || cell.colSpan > 1))
      mergedTables++
    pictures += objects.filter((object) => object.kind === 'pic').length
    const block = byRef.get(ref)
    if (!block) continue
    checkChars += checks(block.text)
    if (table) {
      const refs = new Set(table.cells.map((cell) => cell.ref))
      for (const cell of block.cells)
        if (refs.has(cell.ref)) checkChars += checks(cell.text)
    }
  }
  return {
    mergedTables,
    checkChars,
    pictures,
    truncated: structure.truncated || structure.omitted_blocks > 0,
  }
}

function paragraphTexts(blocks: Block[]) {
  const texts = new Map<string, string>()
  for (const block of blocks) {
    texts.set(block.ref, block.text)
    for (const { paragraphRefs, text } of block.cells) {
      const parts = paragraphRefs.length === 1 ? [text] : text.split('\n')
      if (parts.length === paragraphRefs.length)
        paragraphRefs.forEach((ref, index) => texts.set(ref, parts[index]))
    }
  }
  return texts
}

export function copyEditSignals(
  structure: DeriveStructure | undefined,
  model?: Model,
): JsonObject {
  if (!model) return { formSignals: 'unknown' }
  const blocks = [...model.fixedBlocks, ...model.blocks]
  if (model.leadingBlock) blocks.push(model.leadingBlock)
  const signals: JsonObject = {
    formSignals: structure ? counts(structure, blocks) : 'unknown',
  }
  if (!model.bindings.length) return signals
  const texts = paragraphTexts(blocks)
  const anchors: JsonObject[] = []
  for (const { marker, representativeRef } of model.bindings) {
    const text = texts.get(representativeRef)
    if (!text?.trim()) continue
    const points = [...text]
    // Structure refs are not editor anchors; the text is what a model can quote.
    anchors.push({
      marker,
      text: points.slice(0, 40).join(''),
      ...(points.length > 40 ? { truncated: true } : {}),
    })
    if (anchors.length === RULES.bindings) break
  }
  if (anchors.length) signals.roleAnchors = anchors
  return signals
}
