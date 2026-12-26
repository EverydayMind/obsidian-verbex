import type { TemplateBinding } from '../../core/document-jobs/decompose/jobDecomposition'
import { sampleMarks } from '../../core/document-jobs/decompose/sampleMarks'
import { rolePrefixes } from '../../core/document-jobs/decompose/v2Guidance'

import type { analyzeJobDecomposition } from './analyzeJobDecomposition'

export type Analysis = Extract<
  NonNullable<Awaited<ReturnType<typeof analyzeJobDecomposition>>>,
  { model: unknown }
>

export function analyzedTemplateBinding(
  pair: NonNullable<Analysis['pair']>,
): TemplateBinding {
  const { record } = pair
  return {
    path: pair.path,
    textPath: pair.textPath,
    dialect: record?.dialect,
    ...currentTemplateIdentity(pair),
    sourcePath: record?.sourcePath,
    sourceSha256: record?.sourceSha256,
  }
}

export function currentTemplateIdentity(pair: NonNullable<Analysis['pair']>) {
  return {
    sha256: pair.sha256,
    state: pair.templateState,
    decompositionId: pair.record?.decompositionId,
    rulesVersion: pair.record?.rulesVersion,
    catalogVersion: pair.record?.catalogVersion,
  }
}

/** Both preparation paths use the current pair when it has already been saved. */
export function decompositionContractInput({
  pair,
  model,
  bundle,
  markdown,
}: Analysis) {
  const markers = pair?.markers ?? model.bindings.map((b) => b.marker)
  const prefixes =
    pair?.prefixes ??
    Object.fromEntries(bundle.bindings.map((b) => [b.marker, b.prefix]))
  const text = pair?.markdown ?? markdown
  return {
    rolePrefixes: rolePrefixes(markers, prefixes),
    roleMarks: sampleMarks(text, prefixes),
    markers,
    prefixes,
    markdown: text,
  }
}
