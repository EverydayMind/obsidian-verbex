import type { JsonObject } from '../../../provider/interop/protocol'
import * as modelText from '../documentContractText'

import { MD_DIALECT_V2 } from './dialectV2'
import type { fixedCopyReceipt } from './fixedCopy'
import { fixedCopyContract } from './fixedCopyContract'
import { v2Guidance } from './v2Guidance'

/** Template inventories describe syntax only; no invented measurement counts. */
export function decompositionDraftContract(input: {
  markers: string[]
  prefixes?: Record<string, string>
  markdown?: string
  meta: Record<string, unknown>
  templatePath: string
  textPath: string
  base?: JsonObject
  differences?: unknown
  dialect?: string
  fixedCopy?: Parameters<typeof fixedCopyReceipt>[0]
  template?: Parameters<typeof fixedCopyReceipt>[1]
}): JsonObject {
  const dialect = input.dialect ?? MD_DIALECT_V2
  const meta = Object.fromEntries(
    Object.entries(input.meta).filter(
      ([k, v]) => /^[A-Za-z][A-Za-z0-9_]*$/.test(k) && typeof v === 'string',
    ),
  )
  const frontmatter = [
    '---',
    `hwpx-dialect: ${JSON.stringify(dialect)}`,
    `hwpx-template: ${JSON.stringify(`[[${input.templatePath.split('/').pop() ?? ''}]]`)}`,
    '---',
  ].join('\n')
  const { role_counts: _counts, ...base } = input.base ?? {}
  return {
    tables: modelText.decompositionTables(),
    style_facts: {},
    roles_dropped: [],
    not_supported: [modelText.decompositionUnmeasured()],
    ...base,
    ...fixedCopyContract(input.fixedCopy, input.template, Object.keys(meta)),
    dialect,
    ...v2Guidance(input.markers, input.prefixes ?? {}, input.markdown ?? ''),
    reference_text_path: input.textPath,
    frontmatter,
    meta_keys: Object.keys(meta),
    ...(input.differences
      ? {
          differences: JSON.parse(
            JSON.stringify(input.differences),
          ) as JsonObject[string],
        }
      : {}),
  }
}
