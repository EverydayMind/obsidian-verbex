import {
  SQL,
  and,
  asc,
  cosineDistance,
  count,
  countDistinct,
  desc,
  eq,
  getTableColumns,
  gt,
  ilike,
  inArray,
  isNotNull,
  like,
  max,
  min,
  or,
  sql,
  sum,
} from 'drizzle-orm'
import { PgliteDatabase } from 'drizzle-orm/pglite'
import { App } from 'obsidian'

import {
  EmbeddingDbStats,
  EmbeddingModelClient,
} from '../../../types/embedding'
import { DatabaseNotInitializedException } from '../../exception'
import { InsertEmbedding, SelectEmbedding, embeddingTable } from '../../schema'

import type { VectorPage } from './vectorBlocks'

export type EmbeddingSearchScope = {
  files: string[]
  folders: string[]
}

export type IndexedChunkMetadata = Omit<
  SelectEmbedding,
  'embedding' | 'content'
> & {
  /** Present only for callers that still hold a legacy hydrated row. */
  content?: string
}

export type IndexedChunkMetadataPage = {
  afterId?: number
  paths?: readonly string[]
  limit: number
}

export type EmbeddingSearchMetadata = Omit<
  SelectEmbedding,
  'embedding' | 'content'
> & {
  similarity: number
}

export type EmbeddingIndexSummary = {
  rowCount: number
  indexedFilesCount: number
  totalDataBytes: number
  contentBytes: number
  embeddingBytes: number
  metadataBytes: number
  tableBytes: number
  indexBytes: number
}

export type EmbeddingRowMeta = {
  id: number
  path: string
  mtime: number
  model: string
  dimension: number
}

export type EmbeddingTextRow = {
  id: number
  text: string | null
}

export class VectorRepository {
  private app: App
  private db: PgliteDatabase | null

  constructor(app: App, db: PgliteDatabase | null) {
    this.app = app
    this.db = db
  }

  async getIndexedFileMtimes(
    embeddingModel: EmbeddingModelClient,
  ): Promise<Map<string, { min: number; max: number }>> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    const rows = await this.db
      .select({
        path: embeddingTable.path,
        minMtime: min(embeddingTable.mtime),
        maxMtime: max(embeddingTable.mtime),
      })
      .from(embeddingTable)
      .where(eq(embeddingTable.model, embeddingModel.id))
      .groupBy(embeddingTable.path)
    const map = new Map<string, { min: number; max: number }>()
    for (const row of rows) {
      if (row.minMtime !== null && row.maxMtime !== null) {
        map.set(row.path, { min: row.minMtime, max: row.maxMtime })
      }
    }
    return map
  }

  async getIndexedDocumentVersions(
    embeddingModel: EmbeddingModelClient,
  ): Promise<Map<string, string>> {
    if (!this.db) throw new DatabaseNotInitializedException()
    // The rows of a file are stored together. Its first and last one tell the
    // version; unpacking the metadata of every row takes most of a second.
    const endsOfFiles = this.db
      .select({
        id: sql`unnest(array[${min(embeddingTable.id)}, ${max(embeddingTable.id)}])`,
      })
      .from(embeddingTable)
      .where(
        and(
          eq(embeddingTable.model, embeddingModel.id),
          or(
            ilike(embeddingTable.path, '%.hwp'),
            ilike(embeddingTable.path, '%.hwpx'),
            ilike(embeddingTable.path, '%.pdf'),
          ),
        ),
      )
      .groupBy(embeddingTable.path)
    const rows = await this.db
      .select({
        path: embeddingTable.path,
        version: sql<string>`${embeddingTable.metadata}->>'extractorVersion'`,
        revision: sql<string>`${embeddingTable.metadata}->>'revisionHash'`,
      })
      .from(embeddingTable)
      .where(inArray(embeddingTable.id, endsOfFiles))
    const versions = new Map<string, string>()
    for (const { path, version, revision } of rows) {
      const key = `${version}:${revision}`
      const other = versions.get(path)
      versions.set(path, other === undefined || other === key ? key : '')
    }
    return versions
  }

  async getIndexedFilePaths(
    embeddingModel: EmbeddingModelClient,
  ): Promise<string[]> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    const indexedFiles = await this.db
      .selectDistinct({ path: embeddingTable.path })
      .from(embeddingTable)
      .where(eq(embeddingTable.model, embeddingModel.id))
    return indexedFiles.map(({ path }) => path)
  }

  async getVectorsByFilePath(
    filePath: string,
    embeddingModel: EmbeddingModelClient,
  ): Promise<SelectEmbedding[]> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    const fileVectors = await this.db
      .select()
      .from(embeddingTable)
      .where(
        and(
          eq(embeddingTable.path, filePath),
          eq(embeddingTable.model, embeddingModel.id),
        ),
      )
    return fileVectors
  }

  async deleteVectorsForSingleFile(
    filePath: string,
    embeddingModel: EmbeddingModelClient,
  ): Promise<void> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    await this.db
      .delete(embeddingTable)
      .where(
        and(
          eq(embeddingTable.path, filePath),
          eq(embeddingTable.model, embeddingModel.id),
        ),
      )
  }

  /** Returns whether any of the files had rows. */
  async deleteVectorsForMultipleFiles(
    filePaths: string[],
    embeddingModel: EmbeddingModelClient,
  ): Promise<boolean> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    if (filePaths.length === 0) {
      return false
    }
    const { affectedRows } = await this.db
      .delete(embeddingTable)
      .where(
        and(
          inArray(embeddingTable.path, filePaths),
          eq(embeddingTable.model, embeddingModel.id),
        ),
      )
    return affectedRows !== 0
  }

  async clearAllVectors(embeddingModel: EmbeddingModelClient): Promise<void> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    await this.db
      .delete(embeddingTable)
      .where(eq(embeddingTable.model, embeddingModel.id))
  }

  async getReusableVectors(
    hashesByPath: ReadonlyMap<string, ReadonlySet<string>>,
    embeddingModel: EmbeddingModelClient,
  ): Promise<Map<string, Map<string, number[]>>> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    const vectorsByPath = new Map<string, Map<string, number[]>>()
    if (hashesByPath.size === 0) return vectorsByPath

    const embedHash = sql<string>`${embeddingTable.metadata}->>'embedHash'`
    const candidates = await this.db
      .select({
        id: embeddingTable.id,
        path: embeddingTable.path,
        hash: embedHash,
      })
      .from(embeddingTable)
      .where(
        and(
          inArray(embeddingTable.path, [...hashesByPath.keys()]),
          eq(embeddingTable.model, embeddingModel.id),
          eq(embeddingTable.dimension, embeddingModel.dimension),
          sql`${embedHash} is not null`,
        ),
      )

    const matches = candidates.filter(({ path, hash }) =>
      hashesByPath.get(path)?.has(hash),
    )
    for (let start = 0; start < matches.length; start += 1000) {
      const batch = matches.slice(start, start + 1000)
      const rows = await this.db
        .select({ id: embeddingTable.id, embedding: embeddingTable.embedding })
        .from(embeddingTable)
        .where(
          inArray(
            embeddingTable.id,
            batch.map(({ id }) => id),
          ),
        )
      const byId = new Map(rows.map((row) => [row.id, row.embedding]))
      for (const { id, path, hash } of batch) {
        const embedding = byId.get(id)
        if (!embedding) continue
        let vectors = vectorsByPath.get(path)
        if (!vectors)
          vectorsByPath.set(path, (vectors = new Map<string, number[]>()))
        vectors.set(hash, embedding)
      }
    }
    return vectorsByPath
  }

  async replaceVectorsForFiles(
    paths: string[],
    embeddingModel: EmbeddingModelClient,
    rows: InsertEmbedding[],
  ): Promise<void> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    await this.db.transaction(async (tx) => {
      await tx
        .delete(embeddingTable)
        .where(
          and(
            inArray(embeddingTable.path, paths),
            eq(embeddingTable.model, embeddingModel.id),
          ),
        )
      for (let start = 0; start < rows.length; start += 100) {
        await tx.insert(embeddingTable).values(rows.slice(start, start + 100))
      }
    })
  }

  /** Rows from before the note's name became part of the embedded text. */
  async countNotesIndexedWithoutName(modelId: string): Promise<number> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    // The rows of a note are stored together: one of them answers for all.
    const oneRowPerNote = this.db
      .select({ id: min(embeddingTable.id) })
      .from(embeddingTable)
      .where(
        and(
          eq(embeddingTable.model, modelId),
          sql`${embeddingTable.path} ~* '[.](md|txt)$'`,
        ),
      )
      .groupBy(embeddingTable.path)
    const [row] = await this.db
      .select({ total: count() })
      .from(embeddingTable)
      .where(
        and(
          inArray(embeddingTable.id, oneRowPerNote),
          sql`${embeddingTable.metadata}->>'embedHash' is null`,
        ),
      )
    return row.total
  }

  async getAllIndexedChunks(
    embeddingModel: EmbeddingModelClient,
  ): Promise<Omit<SelectEmbedding, 'embedding'>[]> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    const { embedding, ...columnsWithoutEmbedding } =
      getTableColumns(embeddingTable)
    return await this.db.transaction(
      async (tx) => {
        const result: Omit<SelectEmbedding, 'embedding'>[] = []
        let lastId: number | undefined
        for (;;) {
          const page = await tx
            .select(columnsWithoutEmbedding)
            .from(embeddingTable)
            .where(
              and(
                eq(embeddingTable.model, embeddingModel.id),
                eq(embeddingTable.dimension, embeddingModel.dimension),
                lastId === undefined
                  ? undefined
                  : gt(embeddingTable.id, lastId),
              ),
            )
            .orderBy(asc(embeddingTable.id))
            .limit(500)
          result.push(...page)
          if (page.length < 500) return result
          lastId = page[page.length - 1].id
        }
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    )
  }

  /** Read only chunks belonging to the requested paths, in one snapshot. */
  async getIndexedChunksByPaths(
    paths: readonly string[],
    embeddingModel: EmbeddingModelClient,
  ): Promise<Omit<SelectEmbedding, 'embedding'>[]> {
    if (!this.db) throw new DatabaseNotInitializedException()
    const uniquePaths = [...new Set(paths)]
    if (uniquePaths.length === 0) return []
    const { embedding, ...columnsWithoutEmbedding } =
      getTableColumns(embeddingTable)
    return await this.db.transaction(
      async (tx) => {
        const result: Omit<SelectEmbedding, 'embedding'>[] = []
        for (let offset = 0; offset < uniquePaths.length; offset += 500) {
          const pagePaths = uniquePaths.slice(offset, offset + 500)
          let lastId: number | undefined
          for (;;) {
            const page = await tx
              .select(columnsWithoutEmbedding)
              .from(embeddingTable)
              .where(
                and(
                  inArray(embeddingTable.path, pagePaths),
                  eq(embeddingTable.model, embeddingModel.id),
                  eq(embeddingTable.dimension, embeddingModel.dimension),
                  lastId === undefined
                    ? undefined
                    : gt(embeddingTable.id, lastId),
                ),
              )
              .orderBy(asc(embeddingTable.id))
              .limit(500)
            result.push(...page)
            if (page.length < 500) break
            lastId = page[page.length - 1].id
          }
        }
        return result.sort((a, b) => a.id - b.id)
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    )
  }

  async getEmbeddingIndexSummary(
    embeddingModel: EmbeddingModelClient,
  ): Promise<EmbeddingIndexSummary> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    const [row] = await this.db
      .select({
        rowCount: count(),
        indexedFilesCount: countDistinct(embeddingTable.path),
        totalDataBytes:
          sql<number>`coalesce(sum(pg_column_size(${embeddingTable}.*)), 0)`.mapWith(
            Number,
          ),
        contentBytes:
          sql<number>`coalesce(sum(pg_column_size(${embeddingTable.content})), 0)`.mapWith(
            Number,
          ),
        embeddingBytes:
          sql<number>`coalesce(sum(pg_column_size(${embeddingTable.embedding})), 0)`.mapWith(
            Number,
          ),
        metadataBytes:
          sql<number>`coalesce(sum(pg_column_size(${embeddingTable.metadata})), 0)`.mapWith(
            Number,
          ),
        tableBytes: sql<number>`pg_relation_size('embeddings')`.mapWith(Number),
        indexBytes: sql<number>`pg_indexes_size('embeddings')`.mapWith(Number),
      })
      .from(embeddingTable)
      .where(
        and(
          eq(embeddingTable.model, embeddingModel.id),
          eq(embeddingTable.dimension, embeddingModel.dimension),
        ),
      )

    return {
      rowCount: Number(row?.rowCount ?? 0),
      indexedFilesCount: Number(row?.indexedFilesCount ?? 0),
      totalDataBytes: Number(row?.totalDataBytes ?? 0),
      contentBytes: Number(row?.contentBytes ?? 0),
      embeddingBytes: Number(row?.embeddingBytes ?? 0),
      metadataBytes: Number(row?.metadataBytes ?? 0),
      tableBytes: Number(row?.tableBytes ?? 0),
      indexBytes: Number(row?.indexBytes ?? 0),
    }
  }

  /** One page of chunk metadata with stored BM25 statistics, without bodies. */
  async getIndexedChunkMetadataPage(
    embeddingModel: EmbeddingModelClient,
    { afterId, paths, limit }: IndexedChunkMetadataPage,
  ): Promise<IndexedChunkMetadata[]> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    const { embedding, content, ...columnsWithoutBody } =
      getTableColumns(embeddingTable)
    return await this.db
      .select(columnsWithoutBody)
      .from(embeddingTable)
      .where(
        and(
          eq(embeddingTable.model, embeddingModel.id),
          eq(embeddingTable.dimension, embeddingModel.dimension),
          afterId === undefined ? undefined : gt(embeddingTable.id, afterId),
          paths === undefined ? undefined : inArray(embeddingTable.path, paths),
        ),
      )
      .orderBy(asc(embeddingTable.id))
      .limit(limit)
  }

  async performSimilaritySearch(
    queryVector: number[],
    embeddingModel: EmbeddingModelClient,
    options: {
      minSimilarity: number
      limit: number
      scope?: EmbeddingSearchScope
    },
  ): Promise<
    (Omit<SelectEmbedding, 'embedding'> & {
      similarity: number
    })[]
  > {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    const similarity = sql<number>`1 - (${cosineDistance(embeddingTable.embedding, queryVector)})`
    const similarityCondition = gt(similarity, options.minSimilarity)

    const scopeCondition = this.getScopeCondition(options.scope)

    const similaritySearchResults = await this.db
      .select({
        ...(() => {
          const { embedding, ...rest } = getTableColumns(embeddingTable)
          return rest
        })(),
        similarity,
      })
      .from(embeddingTable)
      .where(
        and(
          similarityCondition,
          scopeCondition,
          eq(embeddingTable.model, embeddingModel.id),
          eq(embeddingTable.dimension, embeddingModel.dimension), // include this to fully utilize partial index
        ),
      )
      .orderBy((t) => [desc(t.similarity), asc(embeddingTable.id)])
      .limit(options.limit)

    return similaritySearchResults
  }

  async countVectorRows(embeddingModel: EmbeddingModelClient): Promise<number> {
    if (!this.db) throw new DatabaseNotInitializedException()
    const [row] = await this.db
      .select({ count: count() })
      .from(embeddingTable)
      .where(this.vectorLoadCondition(embeddingModel))
    return row.count
  }

  async getVectorPage(
    embeddingModel: EmbeddingModelClient,
    page: { afterId: number; limit: number; paths?: string[] },
  ): Promise<VectorPage> {
    if (!this.db) throw new DatabaseNotInitializedException()
    const rows = this.db
      .select({
        id: embeddingTable.id,
        path: embeddingTable.path,
        embedding: embeddingTable.embedding,
      })
      .from(embeddingTable)
      .where(
        and(
          this.vectorLoadCondition(embeddingModel),
          gt(embeddingTable.id, page.afterId),
          page.paths ? inArray(embeddingTable.path, page.paths) : undefined,
        ),
      )
      .orderBy(asc(embeddingTable.id))
      .limit(page.limit)
    const result = await this.db.execute<{
      v: string | null
      ids: number[] | null
      paths: string[] | null
    }>(sql`
      select encode(string_agg(vector_send(embedding), ''::bytea order by id), 'hex') as v,
        array_agg(id order by id) as ids, array_agg(path order by id) as paths
      from (${rows}) t
    `)
    const { v, ids, paths } = result.rows[0]
    return { v: v ?? '', ids: ids ?? [], paths: paths ?? [] }
  }

  private vectorLoadCondition(model: EmbeddingModelClient) {
    return and(
      eq(embeddingTable.model, model.id),
      eq(embeddingTable.dimension, model.dimension),
      isNotNull(embeddingTable.embedding),
    )
  }

  /**
   * Performs the vector ranking phase without transferring chunk bodies.
   * Call getIndexedChunksByIds for the small set of candidates that survive
   * ranking or need to be sent to a reranker.
   */
  async performSimilaritySearchMetadata(
    queryVector: number[],
    embeddingModel: EmbeddingModelClient,
    options: {
      minSimilarity: number
      limit: number
      scope?: EmbeddingSearchScope
      ids?: readonly number[]
    },
  ): Promise<EmbeddingSearchMetadata[]> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    const similarity = sql<number>`1 - (${cosineDistance(embeddingTable.embedding, queryVector)})`
    const similarityCondition = gt(similarity, options.minSimilarity)
    const scopeCondition = this.getScopeCondition(options.scope)

    return await this.db
      .select({
        id: embeddingTable.id,
        path: embeddingTable.path,
        mtime: embeddingTable.mtime,
        model: embeddingTable.model,
        dimension: embeddingTable.dimension,
        metadata: embeddingTable.metadata,
        similarity,
      })
      .from(embeddingTable)
      .where(
        and(
          similarityCondition,
          scopeCondition,
          options.ids
            ? sql`${embeddingTable.id} = any(${sql.param(options.ids)}::int[])`
            : undefined,
          eq(embeddingTable.model, embeddingModel.id),
          eq(embeddingTable.dimension, embeddingModel.dimension),
        ),
      )
      .orderBy((t) => [desc(t.similarity), asc(embeddingTable.id)])
      .limit(options.limit)
  }

  /** Hydrates only the requested vector rows, including their stored bodies. */
  async getIndexedChunksByIds(
    ids: readonly number[],
    embeddingModel: EmbeddingModelClient,
  ): Promise<Omit<SelectEmbedding, 'embedding'>[]> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    if (ids.length === 0) {
      return []
    }
    const { embedding, ...columnsWithoutEmbedding } =
      getTableColumns(embeddingTable)
    const uniqueIds = [...new Set(ids)]
    const pageSize = 500
    if (uniqueIds.length <= pageSize) {
      return await this.db
        .select(columnsWithoutEmbedding)
        .from(embeddingTable)
        .where(
          and(
            inArray(embeddingTable.id, uniqueIds),
            eq(embeddingTable.model, embeddingModel.id),
            eq(embeddingTable.dimension, embeddingModel.dimension),
          ),
        )
    }
    return await this.db.transaction(
      async (tx) => {
        const result: Omit<SelectEmbedding, 'embedding'>[] = []
        for (let offset = 0; offset < uniqueIds.length; offset += pageSize) {
          const page = await tx
            .select(columnsWithoutEmbedding)
            .from(embeddingTable)
            .where(
              and(
                inArray(
                  embeddingTable.id,
                  uniqueIds.slice(offset, offset + pageSize),
                ),
                eq(embeddingTable.model, embeddingModel.id),
                eq(embeddingTable.dimension, embeddingModel.dimension),
              ),
            )
          result.push(...page)
        }
        return result
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    )
  }

  /**
   * Bounded metadata-only pagination for a single file path (no content or
   * embedding columns). Used by ContextForestService to select up to 3
   * evenly distributed valid-revision chunk IDs per note without OOM.
   */
  async getVectorChunkMetadataPageByPath(
    filePath: string,
    embeddingModel: EmbeddingModelClient,
    options: {
      afterId?: number
      limit?: number
    } = {},
  ): Promise<IndexedChunkMetadata[]> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    const pageLimit = Math.min(128, Math.max(1, options.limit ?? 128))
    const afterCondition =
      typeof options.afterId === 'number'
        ? gt(embeddingTable.id, options.afterId)
        : undefined
    return await this.db
      .select({
        id: embeddingTable.id,
        path: embeddingTable.path,
        mtime: embeddingTable.mtime,
        model: embeddingTable.model,
        dimension: embeddingTable.dimension,
        metadata: embeddingTable.metadata,
      })
      .from(embeddingTable)
      .where(
        and(
          eq(embeddingTable.path, filePath),
          eq(embeddingTable.model, embeddingModel.id),
          eq(embeddingTable.dimension, embeddingModel.dimension),
          afterCondition,
        ),
      )
      .orderBy(asc(embeddingTable.id))
      .limit(pageLimit)
  }

  /**
   * Hydrates only stored embedding vectors (and locator metadata, without chunk
   * body content) for selected representative chunk IDs.
   */
  async getVectorEmbeddingsByIds(
    ids: readonly number[],
    embeddingModel: EmbeddingModelClient,
  ): Promise<Omit<SelectEmbedding, 'content'>[]> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    if (ids.length === 0) {
      return []
    }
    return await this.db
      .select({
        id: embeddingTable.id,
        path: embeddingTable.path,
        mtime: embeddingTable.mtime,
        model: embeddingTable.model,
        dimension: embeddingTable.dimension,
        embedding: embeddingTable.embedding,
        metadata: embeddingTable.metadata,
      })
      .from(embeddingTable)
      .where(
        and(
          inArray(embeddingTable.id, [...ids]),
          eq(embeddingTable.model, embeddingModel.id),
          eq(embeddingTable.dimension, embeddingModel.dimension),
        ),
      )
      .orderBy(asc(embeddingTable.id))
  }

  /**
   * Single-predicate metadata lookup by path for the in-memory note vector cache.
   * Model, dimension, and mtime filtering are performed in JS so PGlite's
   * stats-free planner uses the path index without BitmapAnd or full scans.
   */
  async getEmbeddingRowMetaByPaths(
    paths: readonly string[],
  ): Promise<EmbeddingRowMeta[]> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    if (paths.length === 0) {
      return []
    }
    const rows = await this.db
      .select({
        id: embeddingTable.id,
        path: embeddingTable.path,
        mtime: embeddingTable.mtime,
        model: embeddingTable.model,
        dimension: embeddingTable.dimension,
      })
      .from(embeddingTable)
      .where(inArray(embeddingTable.path, [...paths]))
    return rows.map((row) => ({
      id: row.id,
      path: row.path,
      mtime: typeof row.mtime === 'number' ? row.mtime : Number(row.mtime),
      model: row.model,
      dimension: row.dimension,
    }))
  }

  /**
   * Single-predicate raw vector text lookup by primary key for the in-memory
   * note vector cache. Avoids customVector's zod JSON parsing overhead.
   */
  async getEmbeddingTextsByIds(
    ids: readonly number[],
  ): Promise<EmbeddingTextRow[]> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }
    if (ids.length === 0) {
      return []
    }
    return await this.db
      .select({
        id: embeddingTable.id,
        text: sql<string | null>`${embeddingTable.embedding}::text`,
      })
      .from(embeddingTable)
      .where(inArray(embeddingTable.id, [...ids]))
  }

  private getScopeCondition(scope?: EmbeddingSearchScope): SQL | undefined {
    if (!scope) {
      return undefined
    }
    const conditions: (SQL | undefined)[] = []
    if (scope.files.length > 0) {
      conditions.push(inArray(embeddingTable.path, scope.files))
    }
    if (scope.folders.length > 0) {
      conditions.push(
        or(
          ...scope.folders.map((folder) =>
            like(embeddingTable.path, `${folder.replace(/[\\%_]/g, '\\$&')}/%`),
          ),
        ),
      )
    }
    if (conditions.length === 0) {
      return undefined
    }
    return or(...conditions)
  }

  async getEmbeddingStats(): Promise<EmbeddingDbStats[]> {
    if (!this.db) {
      throw new DatabaseNotInitializedException()
    }

    const stats = await this.db
      .select({
        model: embeddingTable.model,
        rowCount: count(),
        totalDataBytes: sum(sql`pg_column_size(${embeddingTable}.*)`).mapWith(
          Number,
        ),
        contentBytes:
          sql<number>`coalesce(sum(pg_column_size(${embeddingTable.content})), 0)`.mapWith(
            Number,
          ),
        embeddingBytes:
          sql<number>`coalesce(sum(pg_column_size(${embeddingTable.embedding})), 0)`.mapWith(
            Number,
          ),
        metadataBytes:
          sql<number>`coalesce(sum(pg_column_size(${embeddingTable.metadata})), 0)`.mapWith(
            Number,
          ),
        tableBytes: sql<number>`pg_relation_size('embeddings')`.mapWith(Number),
        indexBytes: sql<number>`pg_indexes_size('embeddings')`.mapWith(Number),
      })
      .from(embeddingTable)
      .groupBy(embeddingTable.model)
      .orderBy(embeddingTable.model)

    return stats
  }
}
