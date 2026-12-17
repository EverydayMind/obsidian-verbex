import { L } from '../../i18n/modelText'
import type { JsonObject } from '../../provider/interop/protocol'
import { argumentProblem } from '../../provider/interop/schemaSubset'

import { getToolCatalog } from './toolDefinitions'

/**
 * A job tool's own input schema with the root closed. Top-level unknown keys
 * are reported first by unknownToolArgs; this adds nested keys, types, ranges
 * and required fields from the same definition the model sees.
 */
export function jobInputSchema(name: string): JsonObject | undefined {
  const parameters = getToolCatalog().registry[name]?.definition?.function
    .parameters as JsonObject | undefined
  return parameters ? { ...parameters, additionalProperties: false } : undefined
}

export function jobArgumentProblem(
  name: string,
  args: Record<string, unknown>,
): string | undefined {
  const schema = jobInputSchema(name)
  if (!schema) return undefined
  const problem = argumentProblem(schema, args)
  if (!problem) return undefined
  return L({
    ko: `${problem}. 인자를 고쳐 같은 도구를 다시 호출한다.`,
    en: `${problem}. Correct the arguments and call the same tool again.`,
  })
}
