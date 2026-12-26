import { L } from '../../i18n/modelText'
import { estimateTokens } from '../../utils/llm/estimateTokens'
import { truncateTextToTokens } from '../batch/contextPacker'
import { isDocumentPath } from '../rag/documentSources/indexableSources'
import { SourceTextReader } from '../rag/sourceTextReader'

import { batchReadWriteHint } from './batchReadWriteHint'
import * as documentReadText from './documentReadText'
import {
  ToolArgs,
  ToolExecutionContext,
  ToolResult,
  readToolText,
} from './localToolCommon'
import { describeMissingPaths } from './pathSuggestion'
import { readFilesBudget, readFilesRoomOmitted } from './readFilesBudget'
import { requestedReadPaths } from './readFilesRequest'
import { sourceReadHint, unsupportedTextRead } from './sourceReadHint'
import { pendingApprovalSuffix } from './unreadDocumentText'
export async function readFiles(
  args: ToolArgs,
  ctx: ToolExecutionContext,
): Promise<ToolResult> {
  const requested = requestedReadPaths(args.paths)
  if (requested.length === 0)
    return { kind: 'error', message: 'read_files requires "paths".' }
  const uniquePaths = [...new Set(requested)]
  const paths = uniquePaths.slice(0, 20)
  const { maxTokens, roomLimited } = readFilesBudget(
    args.max_tokens,
    ctx.getContextBudget(),
    ctx.readFilesTokenLimit,
  )
  const writeHint = batchReadWriteHint(ctx.exposedToolNames)
  const bodyBudget = Math.max(
    0,
    maxTokens - (writeHint ? estimateTokens(`\n\n${writeHint}`) : 0),
  )
  const sections: string[] = []
  const missing: string[] = []
  const omitted: string[] = []
  const truncated: string[] = []
  const sourceTruncated: string[] = []
  const partialPaths: string[] = []
  const unreadable: string[] = []
  const unreadableDetails: string[] = []
  const unreadStates: string[] = []
  let usedTokens = 0
  for (const path of paths) {
    const document =
      isDocumentPath(path) && ctx.app.vault.getFileByPath?.(path)
        ? await new SourceTextReader(ctx.app).inspectDocument(path)
        : null
    if (document && document.state !== 'ready') {
      unreadable.push(path)
      unreadStates.push(document.state)
      unreadableDetails.push(
        `${path} (state=${document.state}, next=${await sourceReadHint(path, ctx)})`,
      )
      continue
    }
    const content =
      document?.state === 'ready'
        ? document.projection.projection
        : await readToolText(path, ctx)
    if (content === null) {
      const unsupported = await unsupportedTextRead(path, ctx)
      if (unsupported) {
        unreadable.push(path)
        unreadableDetails.push(unsupported)
      } else missing.push(path)
      continue
    }
    const header = `<!-- verbex-read-file:${path} -->\n## File: ${path}${document?.state === 'ready' ? ` (disk_projection, version=${document.version})` : ''}\n\n${document?.state === 'ready' && document.projection.truncated ? documentReadText.partialProjection() : ''}`
    const remaining = bodyBudget - usedTokens
    if (remaining < 200) {
      omitted.push(path)
      continue
    }
    const notice = documentReadText.batchTruncation()
    let section = header + content
    let returnedContent = content
    if (estimateTokens(section) > remaining) {
      if (estimateTokens(header + notice) > remaining) {
        omitted.push(path)
        continue
      }
      let budget = remaining - estimateTokens(header + notice)
      section = header + truncateTextToTokens(content, budget) + notice
      while (estimateTokens(section) > remaining && budget > 0) {
        budget--
        section = header + truncateTextToTokens(content, budget) + notice
      }
      returnedContent = truncateTextToTokens(content, budget)
      truncated.push(path)
    }
    if (document?.state === 'ready' && document.projection.truncated)
      sourceTruncated.push(path)
    if (
      returnedContent &&
      (truncated.includes(path) || sourceTruncated.includes(path))
    )
      partialPaths.push(path)
    sections.push(section)
    usedTokens += estimateTokens(section)
  }
  const recovery: string[] = []
  if (unreadable.length)
    recovery.push(
      documentReadText.unreadable(unreadableDetails.join(', ')) +
        pendingApprovalSuffix(ctx, unreadStates),
    )
  if (missing.length > 0) {
    recovery.push(
      documentReadText.missing(
        describeMissingPaths(
          ctx.app.vault.getFiles(),
          missing,
          paths.filter(
            (p) => ![...missing, ...omitted, ...unreadable].includes(p),
          ),
        ),
      ),
    )
  }
  if (omitted.length > 0) {
    const pathsText = omitted.join(', ')
    recovery.push(
      roomLimited
        ? readFilesRoomOmitted(pathsText)
        : documentReadText.budgetOmitted(pathsText),
    )
  }
  if (uniquePaths.length > paths.length) {
    const extra = uniquePaths.slice(paths.length)
    recovery.push(
      L({
        ko: `20개 경로 제한으로 ${extra.length}개 생략: ${extra.slice(0, 10).join(', ')}`,
        en: `${extra.length} paths omitted by the 20-path limit: ${extra.slice(0, 10).join(', ')}`,
      }),
    )
  }
  const limited = roomLimited && (omitted.length > 0 || truncated.length > 0)
  return {
    kind: 'read',
    evidencePaths: paths.filter(
      (p) =>
        !missing.includes(p) &&
        !omitted.includes(p) &&
        !truncated.includes(p) &&
        !unreadable.includes(p) &&
        !sourceTruncated.includes(p),
    ),
    facts: {
      completeness:
        missing.length ||
        omitted.length ||
        truncated.length ||
        unreadable.length ||
        sourceTruncated.length ||
        uniquePaths.length > paths.length
          ? 'partial'
          : 'complete',
      total: requested.length,
      returned: sections.length,
      ...(limited ? { turnRoomLimit: maxTokens } : {}),
      ...(sourceTruncated.length ? { sourceTruncated: true } : {}),
      ...(partialPaths.length ? { partialPaths } : {}),
      omittedPaths: [
        ...missing,
        ...omitted,
        ...truncated,
        ...unreadable,
        ...sourceTruncated,
        ...uniquePaths.slice(paths.length),
      ].slice(0, 50),
      ...(missing.length
        ? { errorCode: 'not_found' as const }
        : omitted.length ||
            truncated.length ||
            uniquePaths.length > paths.length
          ? { errorCode: 'budget' as const }
          : {}),
    },
    text: [
      documentReadText.batchSummary(
        requested.length,
        sections.length,
        usedTokens,
        maxTokens,
      ),
      ...recovery,
      ...sections,
      ...(sections.length ? [writeHint] : []),
    ]
      .filter(Boolean)
      .join('\n\n'),
  }
}
