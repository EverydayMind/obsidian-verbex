import type { ModelLocale } from '../../i18n/modelLocale'
import type { RequestTool } from '../../types/llm/request'
import {
  evaluationDefinitions,
  evaluationRegistry,
} from '../evaluation/evaluationToolSchemas'
import {
  rewriteDefinitions,
  rewriteRegistry,
} from '../rewrite/rewriteToolSchemas'

import {
  DOCUMENT_JOB_TOOL_REGISTRY,
  getDocumentJobToolDefinitions,
} from './documentJobTools'
import type { ToolRegistryEntry } from './toolRegistryEntry'

/** Host-owned job tools (Document Jobs, then evaluation jobs), in catalog order. */
export const JOB_TOOL_REGISTRY: Record<
  string,
  Omit<ToolRegistryEntry, 'definition'>
> = { ...DOCUMENT_JOB_TOOL_REGISTRY, ...evaluationRegistry, ...rewriteRegistry }

export function getJobToolDefinitions(locale: ModelLocale): RequestTool[] {
  return [
    ...getDocumentJobToolDefinitions(locale),
    ...evaluationDefinitions(locale),
    ...rewriteDefinitions(locale),
  ]
}
