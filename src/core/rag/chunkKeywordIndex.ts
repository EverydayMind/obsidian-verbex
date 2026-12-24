import {
  type ChunkKeywordIndex,
  type ChunkKeywordSnapshot,
  type ChunkKeywordSource,
  emptyChunkKeywordIndex,
  readChunkKeywordSnapshot,
  sameChunkKeywordSource,
} from './chunkKeywordRows'
import { FollowedIndex } from './followedIndex'

export type {
  ChunkKeywordIndex,
  IndexedChunkCandidate,
} from './chunkKeywordRows'

export class ChunkKeywordIndexCache {
  private readonly index = new FollowedIndex<
    ChunkKeywordSource,
    ChunkKeywordSnapshot
  >(readChunkKeywordSnapshot, sameChunkKeywordSource)

  async get(
    source: () => ChunkKeywordSource | null,
  ): Promise<ChunkKeywordIndex> {
    return (await this.index.get(source))?.view ?? emptyChunkKeywordIndex('')
  }

  markChanged(paths: readonly string[]): void {
    this.index.markChanged(paths)
  }

  reset(): void {
    this.index.reset()
  }
}
