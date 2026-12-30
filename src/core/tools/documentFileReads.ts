import { estimateTokens } from '../../utils/llm/estimateTokens'

import { batchReadWriteHint } from './batchReadWriteHint'
import * as documentReadText from './documentReadText'
import {
  ToolArgs,
  ToolExecutionContext,
  ToolResult,
  resolveFile,
} from './localToolCommon'
import { readFilesBudget } from './readFilesBudget'
import { readFilesEntries } from './readFilesEntries'
import { packWithFacts, requestedNotes } from './readFilesFacts'
import { readFilesRecovery } from './readFilesRecovery'
import { requestedReadPaths } from './readFilesRequest'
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
  const { entries, missing, unreadable, unreadableDetails, unreadStates } =
    await readFilesEntries(paths, ctx)
  const { packed, facts } = packWithFacts(
    entries,
    requestedNotes(uniquePaths, ctx),
    {
      bodyBudget,
      factsCap: Math.min(3_000, Math.floor(maxTokens * 0.15)),
      pathsCut: uniquePaths.length > paths.length,
      notePath: (path) => resolveFile(path, ctx, ['md'])?.path,
    },
  )
  const {
    sections,
    omitted,
    truncated,
    sourceTruncated,
    partialPaths,
    usedTokens,
  } = packed
  const recovery = readFilesRecovery({
    ctx,
    paths,
    uniquePaths,
    missing,
    omitted,
    unreadable,
    unreadableDetails,
    unreadStates,
    roomLimited,
  })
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
      facts,
      ...(sections.length ? [writeHint] : []),
    ]
      .filter(Boolean)
      .join('\n\n'),
  }
}
