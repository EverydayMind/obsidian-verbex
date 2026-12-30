import type { ContextPackerResult } from '../core/batch/contextPacker'
import { isAiPrivatePath } from '../security/aiPrivatePaths'
import type { VerbexContextTrace } from '../verbex/types'

export type TableContextSource = { path: string; text: string }

/** Only bodies the presenter rendered in a full (possibly refitted) block. */
export function tableContextSources(
  trace: VerbexContextTrace | null,
  packed: Pick<ContextPackerResult, 'blocks'>,
  mode: 'full' | 'catalog' | 'off',
): TableContextSource[] {
  if (
    !packed.blocks.some(
      ({ packetId, mode }) => packetId === 'base_context' && mode === 'full',
    )
  )
    return []
  return (trace?.items ?? []).flatMap((item) =>
    (item.source === 'mentioned' ||
      (mode !== 'off' && item.source === 'current_note')) &&
    item.included_in_context &&
    !item.truncatedForFit &&
    item.expandedSnippet === undefined &&
    (item.wholeNote || item.wholeSource) &&
    !/\.base$/i.test(item.path) &&
    !isAiPrivatePath(item.path)
      ? [{ path: item.path, text: item.snippet.trim() }]
      : [],
  )
}
