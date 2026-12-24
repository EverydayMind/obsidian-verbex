import { App } from 'obsidian'

import { ensureVaultDir } from '../../../verbex/vault'

import { SourceIdentity, stampSource } from './extractionIdentity'
import { buildProjection } from './projection'
import { DocumentProjectionStore } from './projectionStore'
import { DocumentProjection } from './types'

const root = '.verbex/index/documents'
const markerPath = `${root}/extraction-inflight.json`
type Marker = {
  token: string
  path: string
  sourceStamp: { mtime: number; size: number }
  chunkSize: number
  extractor?: DocumentProjection['extractor']
  pluginId?: string
  ocr: 'off' | 'candidates'
  ephemeral?: true
  startedAt: string
}

export class ExtractionInflight {
  private recovery?: Promise<void>
  constructor(
    private app: App,
    private store: DocumentProjectionStore,
    /** Called when recovery replaced the stored copy of a document. */
    private onRecovered?: () => void,
  ) {}

  recoverOnce(): Promise<void> {
    return (this.recovery ??= this.recover().catch((error) => {
      console.error('Document extraction recovery failed', error)
    }))
  }

  clearWhenSettled(settled: Promise<void>, token: string): Promise<void> {
    return settled
      .then(() => this.clear(token))
      .catch((error) => {
        console.error('Document extraction marker cleanup failed', error)
      })
  }

  async write(
    path: string,
    sourceStamp: Marker['sourceStamp'],
    chunkSize: number,
    pluginId: string | undefined,
    identity: SourceIdentity | undefined,
    ocr: Marker['ocr'],
    ephemeral = false,
  ): Promise<string> {
    const projection = buildProjection(
      path,
      sourceStamp,
      { status: 'timeout', message: 'Previous extraction unfinished' },
      chunkSize,
    )
    stampSource(projection, pluginId, identity)
    const token = `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
    const marker: Marker = {
      token,
      path,
      sourceStamp,
      chunkSize,
      extractor: projection.extractor,
      pluginId: projection.pluginId,
      ocr,
      ...(ephemeral ? { ephemeral: true as const } : {}),
      startedAt: new Date().toISOString(),
    }
    await ensureVaultDir(this.app, root)
    await this.app.vault.adapter.write(markerPath, JSON.stringify(marker))
    return token
  }

  private async read(): Promise<Marker | null> {
    const adapter = this.app.vault.adapter
    if (!(await adapter.exists(markerPath))) return null
    const value = JSON.parse(await adapter.read(markerPath)) as Marker
    if (
      !value.token ||
      !value.path ||
      !value.sourceStamp ||
      typeof value.sourceStamp.mtime !== 'number' ||
      typeof value.sourceStamp.size !== 'number' ||
      typeof value.chunkSize !== 'number' ||
      value.chunkSize <= 0
    )
      throw new Error('Invalid extraction marker')
    return value
  }

  async clear(token: string): Promise<void> {
    if ((await this.read())?.token === token)
      await this.app.vault.adapter.remove(markerPath)
  }

  async recover(): Promise<void> {
    const marker = await this.read()
    if (!marker) return
    if (marker.ephemeral) return this.clear(marker.token)
    const previous = await this.store.read(marker.path)
    if (
      !(
        previous?.status === 'ok' &&
        previous.sourceStamp.mtime === marker.sourceStamp.mtime &&
        previous.sourceStamp.size === marker.sourceStamp.size
      )
    ) {
      const projection = buildProjection(
        marker.path,
        marker.sourceStamp,
        { status: 'timeout', message: 'Previous extraction unfinished' },
        marker.chunkSize,
      )
      projection.extractor = marker.extractor
      projection.pluginId = marker.pluginId
      projection.warnings = [{ code: 'previous_unfinished', count: 1 }]
      await this.store.write(projection)
      this.onRecovered?.()
    }
    await this.clear(marker.token)
  }
}

export function previouslyUnfinished(p: DocumentProjection | null): boolean {
  return !!p?.warnings.some((warning) => warning.code === 'previous_unfinished')
}

export function forceRetry(
  p: DocumentProjection | null,
  force: boolean,
): boolean {
  return force && p?.status !== 'ok' && !previouslyUnfinished(p)
}
