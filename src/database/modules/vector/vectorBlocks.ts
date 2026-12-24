import { yieldToWindow } from '../../../platform/runtime'
import type { EmbeddingModelClient } from '../../../types/embedding'

import type { VectorRepository } from './VectorRepository'

const BLOCK_VALUES = 1_500_000
const MAX_VALUES = 256_000_000
const PATH_BATCH_SIZE = 200
const REBUILD_RATIO = 0.3

export type VectorPage = { v: string; ids: number[]; paths: string[] }

export type VectorBlock = {
  codes: Int8Array
  scales: Float32Array
  ids: Int32Array
  pathIds: Int32Array
  size: number
}

type RowPosition = { block: VectorBlock; row: number }
type PathRows = { id: number; rows: RowPosition[] }

type VectorSource = Pick<VectorRepository, 'countVectorRows' | 'getVectorPage'>

const hexDigits = new Int8Array(128).fill(-1)
for (const [value, digit] of [...'0123456789abcdef'].entries())
  hexDigits[digit.charCodeAt(0)] = value

export class VectorBlocks {
  readonly blocks: VectorBlock[] = []
  readonly paths: string[] = []
  private readonly byPath = new Map<string, PathRows>()
  private readonly blockRows: number
  private totalRows = 0
  private removedRows = 0

  constructor(
    readonly dimension: number,
    readonly tooLarge = false,
  ) {
    this.blockRows = Math.max(1, Math.floor(BLOCK_VALUES / dimension))
  }

  private pathRows(path: string): PathRows {
    let entry = this.byPath.get(path)
    if (!entry) {
      entry = { id: this.paths.length, rows: [] }
      this.paths.push(path)
      this.byPath.set(path, entry)
    }
    return entry
  }

  private append(path: string, id: number, scale: number, codes: Int8Array) {
    let block = this.blocks.at(-1)
    if (!block || block.size === this.blockRows) {
      block = {
        codes: new Int8Array(this.blockRows * this.dimension),
        scales: new Float32Array(this.blockRows),
        ids: new Int32Array(this.blockRows),
        pathIds: new Int32Array(this.blockRows),
        size: 0,
      }
      this.blocks.push(block)
    }
    const entry = this.pathRows(path)
    const row = block.size++
    block.codes.set(codes, row * this.dimension)
    block.scales[row] = scale
    block.ids[row] = id
    block.pathIds[row] = entry.id
    entry.rows.push({ block, row })
    this.totalRows++
  }

  private needsRebuild(paths: Set<string>): boolean {
    if (paths.size > this.byPath.size * REBUILD_RATIO) return true
    let removed = this.removedRows
    for (const path of paths) removed += this.byPath.get(path)?.rows.length ?? 0
    return removed > this.totalRows * REBUILD_RATIO
  }

  private replacePaths(paths: Set<string>, added: VectorBlocks) {
    for (const path of paths) {
      const entry = this.byPath.get(path)
      if (!entry) continue
      for (const { block, row } of entry.rows) block.scales[row] = 0
      this.removedRows += entry.rows.length
      if (added.byPath.has(path)) entry.rows = []
      else this.byPath.delete(path)
    }
    for (const [path, { rows }] of added.byPath) {
      for (const { block, row } of rows) {
        const offset = row * this.dimension
        this.append(
          path,
          block.ids[row],
          block.scales[row],
          block.codes.subarray(offset, offset + this.dimension),
        )
      }
    }
  }

  private appendPage(page: VectorPage, afterId: number, limit: number) {
    const { dimension } = this
    const rowBytes = 4 + 4 * dimension
    if (
      page.ids.length > limit ||
      page.paths.length !== page.ids.length ||
      page.v.length !== page.ids.length * rowBytes * 2
    )
      throw new Error('Unexpected vector page length')
    const bytes = new Uint8Array(page.v.length / 2)
    for (let i = 0; i < bytes.length; i++) {
      const high = hexDigits[page.v.charCodeAt(2 * i)]
      const low = hexDigits[page.v.charCodeAt(2 * i + 1)]
      if (!(high >= 0 && low >= 0)) throw new Error('Invalid vector page')
      bytes[i] = (high << 4) | low
    }
    const view = new DataView(bytes.buffer)
    const values = new Float32Array(dimension)
    const codes = new Int8Array(dimension)
    for (const [row, id] of page.ids.entries()) {
      const offset = row * rowBytes
      if (id <= afterId || view.getUint16(offset) !== dimension)
        throw new Error('Invalid vector page')
      afterId = id
      let squaredNorm = 0
      let largest = 0
      for (let i = 0; i < dimension; i++) {
        const value = view.getFloat32(offset + 4 + 4 * i)
        values[i] = value
        squaredNorm += value * value
        largest = Math.max(largest, Math.abs(value))
      }
      const norm = Math.sqrt(squaredNorm)
      if (!(norm > 0 && Number.isFinite(norm))) continue
      const divisor = largest / 127
      for (let i = 0; i < dimension; i++)
        codes[i] = Math.round(values[i] / divisor)
      this.append(page.paths[row], id, divisor / norm, codes)
    }
  }

  private async readPages(
    source: VectorSource,
    model: EmbeddingModelClient,
    inUse: () => boolean,
    paths?: string[],
  ): Promise<void> {
    const limit = Math.min(
      250,
      Math.max(8, Math.floor(48_000 / this.dimension)),
    )
    let afterId = 0
    while (inUse()) {
      const page = await source.getVectorPage(model, { afterId, limit, paths })
      if (!inUse()) return
      this.appendPage(page, afterId, limit)
      await yieldToWindow()
      if (page.ids.length < limit) return
      afterId = page.ids[page.ids.length - 1]
    }
  }

  static async read(
    source: VectorSource,
    model: EmbeddingModelClient,
    inUse: () => boolean,
    previous?: VectorBlocks,
    paths?: Set<string>,
  ): Promise<VectorBlocks | undefined> {
    if (previous?.tooLarge) return previous
    const next = new VectorBlocks(model.dimension)
    if (previous && paths && !previous.needsRebuild(paths)) {
      const changed = [...paths]
      for (let i = 0; i < changed.length && inUse(); i += PATH_BATCH_SIZE)
        await next.readPages(
          source,
          model,
          inUse,
          changed.slice(i, i + PATH_BATCH_SIZE),
        )
      if (!inUse()) return
      previous.replacePaths(paths, next)
      return previous
    }
    const rows = await source.countVectorRows(model)
    if (!inUse()) return
    if (rows * model.dimension > MAX_VALUES)
      return new VectorBlocks(model.dimension, true)
    await next.readPages(source, model, inUse)
    if (inUse()) return next
  }
}
