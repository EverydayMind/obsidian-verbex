import { isTextFilePath } from '../core/rag/documentSources/textFiles'

import { sourceExcerpt } from './sourceExcerpt'

const LONG_LINE = 2_000
/** Up to a sentence end, else a space, else anywhere. */
const PIECES = /.{1,240}(?:[.!?。]\s+|$)|.{1,240}(?:\s+|$)|.{1,240}/g

/**
 * A transcript saved as TXT can be one line of many thousand characters. Such
 * a line is searched sentence by sentence, so the excerpt shows the part that
 * matches and not where the line begins. Returns '' for any other text.
 */
export function longLineExcerpt(
  text: string,
  path: string,
  query: string,
  maxChars: number,
): string {
  if (!isTextFilePath(path)) return ''
  const lines = text.replace(/\r/g, '').split('\n')
  if (lines.every((line) => line.length <= LONG_LINE)) return ''
  const pieces: string[] = []
  const lineOf: number[] = []
  lines.forEach((line, index) => {
    const parts = line.length > LONG_LINE ? line.match(PIECES) : null
    for (const part of parts ?? [line]) {
      pieces.push(part)
      lineOf.push(index + 1)
    }
  })
  return sourceExcerpt(pieces.join('\n'), query, maxChars).replace(
    /^\[L(\d+)-(\d+);[^\]]*\]$/gm,
    (_, first, last) => `[L${lineOf[+first - 1]}-${lineOf[+last - 1]}]`,
  )
}
