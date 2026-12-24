import type { VectorManager } from '../../database/modules/vector/VectorManager'
import type { SelectEmbedding } from '../../database/schema'
import { yieldToWindow } from '../../platform/runtime'
import type { EmbeddingModelClient } from '../../types/embedding'
import { chunkArray } from '../../utils/common/chunk-array'

import { Bm25Index, type TermFreqDoc, computeTermFreq } from './bm25'
import { isDocumentPath } from './documentSources/indexableSources'

export type IndexedChunkCandidate = Omit<
  SelectEmbedding,
  'embedding' | 'content'
> & {
  content?: string
}

export type ChunkKeywordSource = {
  manager: Pick<
    VectorManager,
    'getIndexedChunkMetadataPage' | 'getIndexedChunksByIds'
  >
  model: EmbeddingModelClient
}

export type ChunkKeywordIndex = {
  modelId: string
  chunks: IndexedChunkCandidate[]
  index: Bm25Index
}

export type ChunkKeywordSnapshot = {
  view: ChunkKeywordIndex
  byPath: Map<string, number[]>
}

type KeywordRow = { chunk: IndexedChunkCandidate; terms: TermFreqDoc }
/** Reading and indexing one page takes about 25 ms. */
const PAGE_SIZE = 250
const PATH_BATCH_SIZE = 200
const REBUILD_RATIO = 0.3

export function sameChunkKeywordSource(
  previous: ChunkKeywordSource | undefined,
  current: ChunkKeywordSource,
): boolean {
  return (
    previous?.manager === current.manager &&
    previous.model.id === current.model.id &&
    previous.model.dimension === current.model.dimension
  )
}

export function emptyChunkKeywordIndex(modelId: string): ChunkKeywordIndex {
  return { modelId, chunks: [], index: new Bm25Index() }
}

function storedTerms(chunk: IndexedChunkCandidate): TermFreqDoc | undefined {
  const { termFreq, termLength } = chunk.metadata
  return termFreq &&
    typeof termLength === 'number' &&
    Number.isInteger(termLength)
    ? { termFreq, length: termLength }
    : undefined
}

async function* keywordPages(
  { manager, model }: ChunkKeywordSource,
  inUse: () => boolean,
  paths?: Set<string>,
): AsyncGenerator<KeywordRow[]> {
  const batches = paths ? chunkArray([...paths], PATH_BATCH_SIZE) : [undefined]
  for (const batch of batches) {
    let afterId: number | undefined
    while (inUse()) {
      const page = await manager.getIndexedChunkMetadataPage(model, {
        afterId,
        paths: batch,
        limit: PAGE_SIZE,
      })
      if (!inUse()) return
      if (!page.length) break
      const legacyIds = page
        .filter((chunk) => !storedTerms(chunk))
        .map(({ id }) => id)
      const legacy = legacyIds.length
        ? await manager.getIndexedChunksByIds(legacyIds, model)
        : []
      if (!inUse()) return
      const contentById = new Map(
        legacy.map(({ id, content }) => [id, content]),
      )
      const names = new Map<string, TermFreqDoc>()
      yield page.map((row) => {
        const terms =
          storedTerms(row) ??
          computeTermFreq(row.content ?? contentById.get(row.id) ?? '')
        const {
          termFreq: _termFreq,
          termLength: _termLength,
          embedHash: _embedHash,
          ...metadata
        } = row.metadata
        return {
          chunk: { ...row, metadata },
          terms: addFileName(terms, row.path, names),
        }
      })
      if (page.length < PAGE_SIZE) break
      afterId = page[page.length - 1].id
      await yieldToWindow()
    }
  }
}

/** Adds to the counts just read from the database; they have no other user. */
function addFileName(
  terms: TermFreqDoc,
  path: string,
  names: Map<string, TermFreqDoc>,
) {
  if (isDocumentPath(path)) return terms
  let name = names.get(path)
  if (!name) {
    const basename = path
      .slice(path.lastIndexOf('/') + 1)
      .replace(/\.[^.]+$/, '')
    name = computeTermFreq(basename)
    names.set(path, name)
  }
  const { termFreq } = terms
  for (const [word, count] of Object.entries(name.termFreq)) {
    const bodyCount = Object.hasOwn(termFreq, word) ? termFreq[word] : 0
    termFreq[word] = bodyCount + count
  }
  return { termFreq, length: terms.length + name.length }
}

function appendRows(
  snapshot: ChunkKeywordSnapshot,
  rows: KeywordRow[],
  removed: number[] = [],
) {
  const { view, byPath } = snapshot
  const index = view.index.change(
    removed,
    rows.map(({ terms }) => terms),
  )
  for (const { chunk } of rows) {
    const number = view.chunks.length
    const positions = byPath.get(chunk.path)
    if (positions) positions.push(number)
    else byPath.set(chunk.path, [number])
    view.chunks.push(chunk)
  }
  return { view: { ...view, index }, byPath }
}

export async function readChunkKeywordSnapshot(
  source: ChunkKeywordSource,
  inUse: () => boolean,
  previous?: ChunkKeywordSnapshot,
  paths?: Set<string>,
): Promise<ChunkKeywordSnapshot | undefined> {
  if (previous && paths && paths.size <= previous.byPath.size * REBUILD_RATIO) {
    const removed = [...paths].flatMap(
      (path) => previous.byPath.get(path) ?? [],
    )
    const { size, liveCount } = previous.view.index
    if (size - liveCount + removed.length <= size * REBUILD_RATIO) {
      const added: KeywordRow[] = []
      for await (const page of keywordPages(source, inUse, paths))
        added.push(...page)
      if (!inUse()) return
      for (const path of paths) previous.byPath.delete(path)
      return appendRows(previous, added, removed)
    }
  }
  let snapshot: ChunkKeywordSnapshot = {
    view: emptyChunkKeywordIndex(source.model.id),
    byPath: new Map(),
  }
  for await (const page of keywordPages(source, inUse)) {
    if (!inUse()) return
    snapshot = appendRows(snapshot, page)
  }
  if (inUse()) return snapshot
}
