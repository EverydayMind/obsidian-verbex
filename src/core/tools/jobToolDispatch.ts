import { dispatchDocumentJob } from '../../provider/interop/documentJobDispatch'
import { DOCUMENT_JOB_TOOL_NAMES } from '../../provider/interop/documentJobTurnPolicy'
import type { NativeProviderHost } from '../../provider/interop/NativeProviderHost'
import type { RequestTool } from '../../types/llm/request'
import {
  dispatchEvaluation,
  isEvaluationTool,
} from '../evaluation/evaluationTools'
import { evaluationTurnNames } from '../evaluation/evaluationTurnPolicy'
import {
  dispatchRewrite,
  isRewriteTool,
  rewriteTurnNames,
} from '../rewrite/rewriteTools'
export function isJobTool(name: string) {
  return (
    isRewriteTool(name) ||
    isEvaluationTool(name) ||
    DOCUMENT_JOB_TOOL_NAMES.some((n) => n === name)
  )
}

export function dispatchJob(...params: Parameters<typeof dispatchDocumentJob>) {
  const [host, name, args, , , , signal] = params
  if (isRewriteTool(name))
    return dispatchRewrite(host, name, args, params[5], signal)
  return isEvaluationTool(name)
    ? dispatchEvaluation(host, name, args, signal)
    : dispatchDocumentJob(...params)
}

export async function jobTurnTools(
  host: NativeProviderHost | undefined,
  request: string,
  enabled: boolean,
  document: boolean,
  excluded: Set<string>,
  available: RequestTool[],
) {
  const allowed = await evaluationTurnNames(host, request, enabled, excluded)
  allowed.push(...(await rewriteTurnNames(host, request, enabled, excluded)))
  if (document) allowed.push(...DOCUMENT_JOB_TOOL_NAMES)
  return available.filter((t) => allowed.includes(t.function.name))
}
