import { explicitDecomposition } from '../../core/document-jobs/decompose/fitness'
import { FORMAT_REUSE_ROUTE } from '../../core/tools/toolDefinitions'

const KOREAN_CONTENT_ONLY =
  /내용만\s*(?:요약|정리|추출|읽|알려|설명|번역)|(?:서식|양식|형식)은\s*(?:자유|상관\s*없|무관|필요\s*없)/
const ENGLISH_CONTENT_ONLY =
  /\b(?:(?:only|just) summarize|summary of the content only|format(?:ting)? (?:is free|doesn't matter|does not matter))\b/i
const KOREAN_KEEP_FORMAT =
  /(?:서식|양식|형식)(?:은|는|을|를|에|대로)?\s*(?:유지|보존|그대로|맞춰|따라)|(?:같은|동일한|기존)\s*(?:서식|양식|형식)/
const ENGLISH_KEEP_FORMAT =
  /\b(?:(?:keep|preserve|retain|reuse|match|follow|use)\s+(?:(?:the|same|original|existing|sample|document's)\s+)*format(?:ting)?|same\s+format(?:ting)?|format(?:ting)?\s+(?:unchanged|as[- ]is))\b/i

export function hasFormatReuseIntent(request: string): boolean {
  return (
    FORMAT_REUSE_ROUTE.test(request) ||
    explicitDecomposition(request) ||
    (request.includes('내용만') && KOREAN_KEEP_FORMAT.test(request)) ||
    (ENGLISH_CONTENT_ONLY.test(request) && ENGLISH_KEEP_FORMAT.test(request))
  )
}

export function isDocumentContentOnly(request: string): boolean {
  return (
    (KOREAN_CONTENT_ONLY.test(request) || ENGLISH_CONTENT_ONLY.test(request)) &&
    !KOREAN_KEEP_FORMAT.test(request) &&
    !ENGLISH_KEEP_FORMAT.test(request)
  )
}
