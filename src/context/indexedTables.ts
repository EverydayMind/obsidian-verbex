import { isTablePath } from '../core/rag/documentSources/textFiles'
import { isAiPrivatePath } from '../security/aiPrivatePaths'

const MAX_RANKED = 3

type IndexedDocument = { path: string; sourcePath?: string }
type TableIndex = {
  peekReadySnapshot?: () => {
    snapshot: { documents: IndexedDocument[] }
  } | null
  rankReadySnapshot?: (
    query: string,
    limit: number,
  ) => { document: IndexedDocument }[] | null
}
/** `ranked` holds the tables that keyword search puts first among tables. */
export type IndexedTables = { all: string[]; ranked: string[] }

/**
 * Tables the search index holds. The index follows a change of what may be
 * searched a moment later, so `allowed` judges by the settings of now.
 */
export function indexedTables(
  index: TableIndex,
  query: string,
  allowed: (path: string) => boolean = () => true,
): IndexedTables {
  const pathsOf = (documents: IndexedDocument[]) =>
    [
      ...new Set(
        documents
          .map(({ path, sourcePath }) => sourcePath ?? path)
          .filter((path) => isTablePath(path) && !isAiPrivatePath(path)),
      ),
    ].filter(allowed)
  const all = pathsOf(index.peekReadySnapshot?.()?.snapshot.documents ?? [])
  if (!all.length) return { all, ranked: [] }
  const hits = index.rankReadySnapshot?.(query, Infinity) ?? []
  return {
    all,
    ranked: pathsOf(hits.map(({ document }) => document)).slice(0, MAX_RANKED),
  }
}
