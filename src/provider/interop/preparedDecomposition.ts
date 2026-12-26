import { decompositionDraftContract } from '../../core/document-jobs/decompose/draftContract'
import { measureFixedCopy } from '../../core/document-jobs/decompose/fixedCopy'
import { stringifyUnknown } from '../../utils/stringifyUnknown'

import {
  type Analysis,
  analyzedTemplateBinding,
  decompositionContractInput,
} from './decompositionContractInput'
import type { JsonObject } from './protocol'
export function preparedDecomposition(analysis: Analysis) {
  const { model, pair, decomposition, bundle } = analysis
  const fixedCopy = measureFixedCopy(model, analysis.decompositionId)
  const template = pair ? analyzedTemplateBinding(pair) : undefined
  const contractInput = decompositionContractInput(analysis)
  return {
    state: 'ready' as const,
    bundle,
    fixedCopy,
    rolePrefixes: contractInput.rolePrefixes,
    roleMarks: contractInput.roleMarks,
    bindings: model.bindings,
    rolesDropped: model.roles_dropped.map((d) => d.marker),
    droppedBindings: [],
    contextsDropped: [],
    roleDropReasons: Object.fromEntries(
      model.roles_dropped.map((d) => [d.marker, d.reason]),
    ),
    decomposition,
    ...(template ? { template } : {}),
    extendContract: (base: JsonObject) =>
      decompositionDraftContract({
        base,
        dialect: String(bundle.dialect),
        ...contractInput,
        fixedCopy,
        template,
        meta: pair?.frontmatter ?? model.meta,
        templatePath: stringifyUnknown(decomposition.facts.template_path),
        textPath: stringifyUnknown(decomposition.facts.text_path),
        differences: (decomposition.facts.fitness as JsonObject)?.differences,
      }),
  }
}
