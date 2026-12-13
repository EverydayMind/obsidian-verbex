import {
  type VaultFileMentionIndex,
  scanTextForVaultFileMentions,
} from '../utils/chat/fileMentions'

const NAME =
  /`[^`\n]+\.hwpx?`|‘[^’\n]+\.hwpx?’|“[^”\n]+\.hwpx?”|「[^」\n]+\.hwpx?」|『[^』\n]+\.hwpx?』|"[^"\n]+\.hwpx?"|'[^'\n]+\.hwpx?'|(?:^|(?<=[\s()[\]{}<>“”‘’「」『』"'`;:!?|]))[^\s()[\]{}<>“”‘’「」『』"'`;:!?|]+\.hwpx?(?![a-z0-9_-]|\.[a-z0-9])/gi
const SAVE = /^\s*(?:(?:으?로\s*(?:저장|내보내))|(?:이?라는\s+이름으로))/
const MAKE = /^\s*으?로\s*(?:만들|작성)/
const ENGLISH_SAVE = /\b(?:save|export)\b.*\b(?:as|to)\s+$/i

/** Mask candidate destinations before the reference census, preserving offsets. */
export function withoutDocumentJobDestinations(
  request: string,
  index: VaultFileMentionIndex,
): string {
  const names = [...request.matchAll(NAME)]
  if (!names.length) return request
  const mentions = scanTextForVaultFileMentions(request, index)
  const masked = request.split('')
  for (const match of names) {
    const end = match.index + match[0].length
    const mention = mentions.find((item) => item.end === end)
    const start = Math.min(mention?.start ?? match.index, match.index)
    const suffix = request.slice(end)
    const prefix =
      request
        .slice(0, start)
        .split(/[!?;\r\n]|\.(?=\s)/)
        .at(-1) ?? ''
    const name = match[0].replace(/^[`‘“「『"']|[`’”」』"']$/g, '')
    const exists =
      mention !== undefined ||
      index.byPath.has(name.replace(/\\/g, '/')) ||
      index.uniqueByName.has(name) ||
      index.ambiguousNames.has(name)
    if (
      SAVE.test(suffix) ||
      (MAKE.test(suffix) && !exists) ||
      ENGLISH_SAVE.test(prefix)
    )
      masked.fill(' ', start, end)
  }
  return masked.join('')
}
