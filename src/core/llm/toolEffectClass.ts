import { canonicalToolName } from '../tools/toolCatalogRegistry'
import {
  type ToolMetadataSource,
  resolveToolMetadata,
} from '../tools/toolMetadata'

import type { ToolEffectClass, ToolEffectSource } from './responseCallPlan'

/**
 * Classifies a tool by its catalog or provider metadata. Only a declared read
 * is `read`; MCP tools, private-transcript (browser) tools and anything the
 * metadata does not explain stay `unknown`.
 */
export function toolEffectClassifier(
  metadata: ToolMetadataSource,
  isMcpTool: (name: string) => boolean,
): ToolEffectSource {
  return (name): ToolEffectClass => {
    if (isMcpTool(name)) return 'unknown'
    const meta = resolveToolMetadata(canonicalToolName(name), metadata)
    if (!meta || meta.privateTranscript) return 'unknown'
    if (meta.category === 'read') return 'read'
    if (
      meta.category === 'write' ||
      meta.category === 'move' ||
      meta.category === 'delete'
    )
      return 'write'
    return 'unknown'
  }
}
