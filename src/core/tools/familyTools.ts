import { type ModelLocale, getModelLocale } from '../../i18n/modelLocale'
import type { RequestTool } from '../../types/llm/request'
import {
  CORE_TOOL_REGISTRY,
  getCoreToolDefinitions,
} from '../obsidian-core/coreTools'
import {
  SCRIPT_TOOL_REGISTRY,
  getScriptToolDefinitions,
} from '../script/scriptDefinition'
import { TIDY_TOOL_REGISTRY, getTidyToolDefinitions } from '../tidy/tidyTools'
import {
  CONVENTION_TOOL_REGISTRY,
  getConventionToolDefinitions,
} from '../vault-conventions/conventionTools'
import * as vaultFacts from '../vault-facts/vaultFactTools'

import type { ToolRegistryEntry } from './toolRegistryEntry'

export const FAMILY_TOOL_REGISTRY: Record<
  string,
  Omit<ToolRegistryEntry, 'definition'>
> = {
  ...TIDY_TOOL_REGISTRY,
  ...vaultFacts.VAULT_FACT_TOOL_REGISTRY,
  ...CONVENTION_TOOL_REGISTRY,
  ...CORE_TOOL_REGISTRY,
  ...SCRIPT_TOOL_REGISTRY,
}

export function getFamilyToolDefinitions(
  locale: ModelLocale = getModelLocale(),
): RequestTool[] {
  return [
    ...getTidyToolDefinitions(locale),
    ...vaultFacts.getVaultFactToolDefinitions(locale),
    ...getConventionToolDefinitions(locale),
    ...getCoreToolDefinitions(locale),
    ...getScriptToolDefinitions(locale),
  ]
}
