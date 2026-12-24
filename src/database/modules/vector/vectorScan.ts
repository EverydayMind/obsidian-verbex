import { yieldToWindow } from '../../../platform/runtime'

import type { VectorBlocks } from './vectorBlocks'
import type { EmbeddingSearchScope } from './VectorRepository'

const MAX_CANDIDATES = 3_000
const MARGIN_FACTOR = 8 / Math.sqrt(12)
const SQL_MARGIN = 0.00001

class TopLowerBounds {
  private readonly heap: number[] = []

  constructor(private readonly limit: number) {}

  get threshold(): number {
    return this.heap.length === this.limit ? this.heap[0] : -Infinity
  }

  add(value: number) {
    const { heap } = this
    if (heap.length < this.limit) {
      let index = heap.length
      heap.push(value)
      while (index > 0) {
        const parent = (index - 1) >> 1
        if (heap[parent] <= value) break
        heap[index] = heap[parent]
        index = parent
      }
      heap[index] = value
    } else if (value > heap[0]) {
      let index = 0
      while (2 * index + 1 < heap.length) {
        let child = 2 * index + 1
        if (child + 1 < heap.length && heap[child + 1] < heap[child]) child++
        if (value <= heap[child]) break
        heap[index] = heap[child]
        index = child
      }
      heap[index] = value
    }
  }
}

function scopedPaths(paths: string[], scope?: EmbeddingSearchScope) {
  if (!scope || (!scope.files.length && !scope.folders.length)) return
  const files = new Set(scope.files)
  const folders = scope.folders.map((folder) => `${folder}/`)
  const matches = new Map<number, boolean>()
  return (id: number) => {
    const cached = matches.get(id)
    if (cached !== undefined) return cached
    const path = paths[id]
    const included =
      files.has(path) || folders.some((prefix) => path.startsWith(prefix))
    matches.set(id, included)
    return included
  }
}

export async function findCandidateIds(
  index: VectorBlocks,
  queryVector: readonly number[],
  options: {
    limit: number
    minSimilarity: number
    scope?: EmbeddingSearchScope
  },
): Promise<number[] | null> {
  const { dimension, blocks, paths, tooLarge } = index
  const { limit, minSimilarity, scope } = options
  if (tooLarge || queryVector.length !== dimension) return null
  const query = Float64Array.from(queryVector, Math.fround)
  let squaredNorm = 0
  for (const value of query) squaredNorm += value * value
  const norm = Math.sqrt(squaredNorm)
  if (!(norm > 0 && Number.isFinite(norm))) return null
  if (limit === 0) return []
  for (let i = 0; i < dimension; i++) query[i] /= norm

  const includesPath = scopedPaths(paths, scope)
  const lowerBounds = new TopLowerBounds(limit)
  const upperBounds: Float64Array[] = []
  let lastPause = performance.now()
  for (const { codes, scales, pathIds, size } of blocks) {
    const upper = new Float64Array(size).fill(-Infinity)
    for (let row = 0; row < size; row++) {
      const scale = scales[row]
      if (!scale || (includesPath && !includesPath(pathIds[row]))) continue
      const offset = row * dimension
      let dot = 0
      for (let i = 0; i < dimension; i++) dot += codes[offset + i] * query[i]
      const score = scale * dot
      const margin = MARGIN_FACTOR * scale + SQL_MARGIN
      lowerBounds.add(score - margin)
      upper[row] = score + margin
    }
    upperBounds.push(upper)
    if (performance.now() - lastPause >= 8) {
      await yieldToWindow()
      lastPause = performance.now()
    }
  }

  const threshold = lowerBounds.threshold
  const candidates: number[] = []
  for (const [index, upper] of upperBounds.entries()) {
    const { ids } = blocks[index]
    for (let row = 0; row < upper.length; row++) {
      if (upper[row] >= threshold && upper[row] > minSimilarity) {
        candidates.push(ids[row])
        if (candidates.length > MAX_CANDIDATES) return null
      }
    }
    if (performance.now() - lastPause >= 8) {
      await yieldToWindow()
      lastPause = performance.now()
    }
  }
  return candidates
}
