import type { ContextPackerResult } from '../core/batch/contextPacker'
import { formatContextItem } from '../prompt/contextVariables'
import type { VerbexContextTrace } from '../verbex/types'

/** Embedded notes and query blocks show text that the note file does not hold. */
const SHOWS_OTHER_TEXT =
  /!\[\[(?![^\]\n]*\.(?:png|jpe?g|gif|svg|webp|bmp|avif)\s*[|\]])|^\s*(?:```|~~~)\s*(?:dataview|dataviewjs|base|tasks|query)\b/im

/**
 * Whether the packed request carries the current note to its last line. The
 * check is on the packed text itself, so a later cut for the budget counts.
 */
export function wholeNoteDelivered(
  context: VerbexContextTrace | null | undefined,
  packed: ContextPackerResult,
  path: string | undefined,
): boolean {
  const note = context?.items.find(
    (item) => item.source === 'current_note' && item.path === path,
  )
  return (
    !!note?.wholeNote &&
    !SHOWS_OTHER_TEXT.test(note.snippet) &&
    packed.text.includes(formatContextItem(note))
  )
}
