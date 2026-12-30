import { isDocumentPath } from '../rag/documentSources/indexableSources'
import { SourceTextReader } from '../rag/sourceTextReader'

import * as documentReadText from './documentReadText'
import { type ToolExecutionContext, readToolText } from './localToolCommon'
import type { ReadEntry } from './readFilesPacking'
import { sourceReadHint, unsupportedTextRead } from './sourceReadHint'

export async function readFilesEntries(
  paths: string[],
  ctx: ToolExecutionContext,
) {
  const entries: ReadEntry[] = []
  const missing: string[] = []
  const unreadable: string[] = []
  const unreadableDetails: string[] = []
  const unreadStates: string[] = []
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
    entries.push({
      path,
      content,
      header,
      sourceTruncated:
        document?.state === 'ready' && document.projection.truncated,
    })
  }
  return { entries, missing, unreadable, unreadableDetails, unreadStates }
}
