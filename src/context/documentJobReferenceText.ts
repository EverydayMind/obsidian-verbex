import {
  type VaultFileMentionIndex,
  scanTextForVaultFileMentions,
} from '../utils/chat/fileMentions'

import { QUOTED_SPAN_RE } from './quotedSpans'

export function documentJobReferenceText(
  request: string,
  index: VaultFileMentionIndex,
) {
  const quotePattern = new RegExp(
    QUOTED_SPAN_RE.source.replace(/\{2,200\}/g, '{1,}'),
    QUOTED_SPAN_RE.flags,
  )
  const unquoted = request.split('')
  const quotes: string[] = []
  for (const quote of request.matchAll(quotePattern)) {
    unquoted.fill(' ', quote.index, quote.index + quote[0].length)
    const value = quote
      .slice(1)
      .find((part) => part !== undefined)
      ?.trim()
    if (value) quotes.push(value)
  }
  const text = unquoted.join('').replace(/(?<!\S)@(?=\S)/g, ' ')
  const mentions = scanTextForVaultFileMentions(text, index)
  const extensions = [...text.matchAll(/\.[a-z][a-z0-9]{0,9}(?=$|[^a-z0-9])/gi)]
  const unresolved = extensions.some((match) => {
    if (!/^\.hwpx?$/i.test(match[0])) return false
    const end = match.index + match[0].length
    const mention = mentions.find((item) => item.end === end)
    return !mention || /[/\\]/.test(text[mention.start - 1] ?? '')
  })
  return { quotes, mentions, extensions, unresolved }
}
