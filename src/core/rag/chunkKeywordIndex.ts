import type { VectorManager } from '../../database/modules/vector/VectorManager'
import type { SelectEmbedding } from '../../database/schema'
import type { EmbeddingModelClient } from '../../types/embedding'

import { Bm25Index, type TermFreqDoc, computeTermFreq } from './bm25'

/** Candidate rows may omit content until the final hydration phase. */
export type IndexedChunkCandidate = Omit<
  SelectEmbedding,
  'embedding' | 'content'
> & {
  content?: string
}

export type ChunkKeywordIndex = {
  modelId: string
  chunks: IndexedChunkCandidate[]
  index: Bm25Index
}

const storedTerms = (chunk: IndexedChunkCandidate): TermFreqDoc | null => {
  const { termFreq, termLength } = chunk.metadata
  return termFreq &&
    typeof termLength === 'number' &&
    Number.isInteger(termLength)
    ? { termFreq, length: termLength }
    : null
}

/** Loads every indexed chunk and builds the keyword index in short slices. */
async function build(
  manager: VectorManager | null,
  model: EmbeddingModelClient,
  inUse: () => boolean,
): Promise<ChunkKeywordIndex> {
  const chunks = (await manager?.getAllIndexedChunkMetadata(model)) ?? []
  const legacyIds = chunks.filter((c) => !storedTerms(c)).map((c) => c.id)
  const legacy =
    legacyIds.length > 0 && manager && inUse()
      ? await manager.getIndexedChunksByIds(legacyIds, model)
      : []
  const contentById = new Map(legacy.map((chunk) => [chunk.id, chunk.content]))
  const index = await Bm25Index.fromTermFreqsSliced(
    chunks.map((chunk) => {
      const stored = storedTerms(chunk)
      if (stored) return stored
      const content = chunk.content ?? contentById.get(chunk.id)
      return content === undefined
        ? { termFreq: {}, length: 0 }
        : computeTermFreq(content)
    }),
  )
  return { modelId: model.id, chunks, index }
}

/**
 * One build at a time for the same index state. A question asks for this index
 * once per linked note, all at once; while the vault index is being updated no
 * finished build is kept, and each of those calls used to build its own.
 */
export class ChunkKeywordIndexBuilds {
  private running: {
    generation: number
    manager: VectorManager | null
    model: EmbeddingModelClient
    result: Promise<ChunkKeywordIndex>
  } | null = null

  get(
    generation: number,
    manager: VectorManager | null,
    model: EmbeddingModelClient,
    /** False once the manager was replaced or released. */
    inUse: () => boolean,
  ): Promise<ChunkKeywordIndex> {
    const running = this.running
    if (
      running &&
      running.generation === generation &&
      running.manager === manager &&
      running.model === model
    )
      return running.result
    const started = {
      generation,
      manager,
      model,
      result: build(manager, model, inUse),
    }
    this.running = started
    const done = () => {
      if (this.running === started) this.running = null
    }
    started.result.then(done, done)
    return started.result
  }
}
