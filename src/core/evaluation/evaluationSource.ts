import type { App } from 'obsidian'

import { asVaultPath, isAiPrivatePath } from '../../security/aiPrivatePaths'
import { strictMatch } from '../rag/documentSources/extractionIdentity'
import { documentQueue } from '../rag/documentSources/extractionQueue'
import type { DocumentProjection } from '../rag/documentSources/types'

type Options = {
  signal?: AbortSignal
  save?: (projection: DocumentProjection) => Promise<void>
}

function facts(projection: DocumentProjection, origin: 'index' | 'once') {
  return {
    status: projection.status,
    origin,
    projection,
    needs_ocr:
      projection.status === 'needs_ocr' || !!projection.quality?.needsOcr,
    ocrCandidatePages: projection.quality?.ocrCandidatePages ?? [],
    truncated: projection.truncated,
    unpaged: projection.chunks
      .filter((c) => projection.pageMode !== 'layout' || c.page == null)
      .map((c) => c.id),
  }
}

/** The caller supplies one confirmed Vault file and optionally a job-local sink. */
export function evaluationSource(
  app: App,
  requested: string,
  options: Options = {},
) {
  const queue = documentQueue(app)
  const { runner } = queue
  return runner.serial(async () => {
    const name = asVaultPath(requested)
    if (!name || name.split('/').some((part) => part === '..' || part === '.'))
      return { status: 'missing' } as const
    const file = app.vault.getFileByPath(name)
    if (!file) return { status: 'missing' } as const
    const { path } = file
    const stamp = { mtime: file.stat.mtime, size: file.stat.size }
    const blocked = () => {
      if (runner.disposed || options.signal?.aborted) return 'cancelled'
      if (isAiPrivatePath(path)) return 'ai_private'
      if (
        file.path !== path ||
        app.vault.getFileByPath(path) !== file ||
        stamp.mtime !== file.stat.mtime ||
        stamp.size !== file.stat.size
      )
        return 'input_changed'
      return undefined
    }
    let reason = blocked()
    if (reason) return { status: reason }
    const cached = await queue.store.read(path)
    reason = blocked()
    if (reason) return { status: reason }
    const { source, approvalNeeded } = runner.resolve(path, false)
    if (
      cached?.status === 'ok' &&
      cached.path === path &&
      cached.sourceStamp.mtime === stamp.mtime &&
      cached.sourceStamp.size === stamp.size &&
      (source.kind !== 'provider' ||
        cached.extractor?.ocrApplied ||
        strictMatch(cached, source.identity))
    )
      return facts(cached, 'index')
    if (source.kind !== 'provider')
      return { status: 'provider_unavailable', approvalNeeded } as const
    const current = () => {
      const next = runner.resolve(path, false).source
      return (
        next.kind === 'provider' &&
        next.pluginId === source.pluginId &&
        next.identity.extractorId === source.identity.extractorId &&
        next.identity.engineVersion === source.identity.engineVersion &&
        next.identity.chunkerVersion === source.identity.chunkerVersion
      )
    }
    const projection = await runner.run({
      file,
      path,
      stamp,
      source,
      force: true,
      previous: null,
      sourceHash: '',
      ocr: 'off',
      chunkSize: queue.settings?.ragOptions.chunkSize ?? 1000,
      signal: options.signal,
      maxPages: () => Infinity,
      allowed: () => !blocked() && current(),
    })
    reason = blocked()
    if (reason) return { status: reason }
    if (!current()) return { status: 'provider_unavailable' } as const
    if (!projection) return { status: 'input_changed' } as const
    if (projection.status === 'extractor_unavailable')
      return { status: 'provider_unavailable' } as const
    await options.save?.(projection)
    return facts(projection, 'once')
  })
}
