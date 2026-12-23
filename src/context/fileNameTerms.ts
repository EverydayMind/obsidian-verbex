import { tokenize } from '../core/rag/bm25'

/** Counts how many distinct words of the request occur in a file name. */
export function fileNameTermScore(query: string): (path: string) => number {
  const terms = [
    ...new Set(tokenize(query).filter((token) => token.length >= 2)),
  ]
  return (path) => {
    const name = (path.split('/').pop() ?? '')
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
    return terms.filter((term) => name.includes(term)).length
  }
}
