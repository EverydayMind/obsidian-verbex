import { DocumentProjection, IndexTextResult } from './types'

export function prepareExtractionResult(
  result: IndexTextResult,
  previous: DocumentProjection | null,
  stamp: { mtime: number; size: number },
  force: boolean,
  maxPages: number,
  sourceHash: string,
): IndexTextResult | null {
  if (
    result.status === 'extractor_unavailable' &&
    previous?.status === 'ok' &&
    previous.sourceStamp.mtime === stamp.mtime &&
    previous.sourceStamp.size === stamp.size
  )
    return null
  if (
    result.status === 'ok' &&
    (result.sourceStamp.mtime !== stamp.mtime ||
      result.sourceStamp.size !== stamp.size)
  )
    return null
  if (!force && result.status === 'ok' && (result.pageCount ?? 0) > maxPages)
    return {
      status: 'too_large_auto',
      message: 'Manual extraction required',
      pageCount: result.pageCount ?? undefined,
      quality: result.quality,
    }
  if (
    result.status === 'ok' &&
    sourceHash &&
    sourceHash !== result.sourceSha256
  )
    return { status: 'corrupted', message: 'Source changed during extraction' }
  return result
}
