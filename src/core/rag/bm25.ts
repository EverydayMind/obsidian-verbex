/**
 * In-memory BM25 (Okapi) index used for lexical search alongside the
 * vector index. The tokenizer is tuned for Korean/CJK notes: CJK words are
 * expanded into 2-gram and 3-gram tokens, with a light Korean particle strip
 * so suffix changes do not hide otherwise relevant notes.
 */

import { runtimeTimers } from '../../platform/runtime'

// Hangul, Han (CJK ideographs), Hiragana/Katakana ranges.
// Unicode escapes keep this stable even when a terminal renders Korean poorly.
const CJK_CHAR_REGEX =
  /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff]/

const KOREAN_PARTICLE_SUFFIXES = [
  '으로서',
  '으로써',
  '으로',
  '에게',
  '에서',
  '부터',
  '까지',
  '처럼',
  '보다',
  '마다',
  '께서',
  '은',
  '는',
  '이',
  '가',
  '을',
  '를',
  '과',
  '와',
  '도',
  '만',
  '의',
  '에',
  '로',
]

/**
 * Tokenizes text into lowercase word tokens. CJK words are additionally
 * expanded into character 2-grams and 3-grams so queries match despite
 * agglutinative suffixes, Korean particles, or missing whitespace.
 */
export function tokenize(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const tokens: string[] = []
  for (const word of words) {
    if (CJK_CHAR_REGEX.test(word)) {
      tokens.push(...tokenizeCjkWord(word))
    } else {
      tokens.push(word)
    }
  }
  return tokens
}

function tokenizeCjkWord(word: string): string[] {
  const tokens = new Set<string>()
  const normalized = stripKoreanParticle(word)
  for (const candidate of [word, normalized]) {
    if (!candidate) {
      continue
    }
    // Count by character, not by UTF-16 unit: a Han character outside the
    // basic plane (U+20000 and up) is two units, and half of it is a token
    // the database rejects as invalid JSON.
    const chars = Array.from(candidate)
    for (let size = 1; size <= 3; size += 1) {
      if (chars.length < size) {
        continue
      }
      for (let i = 0; i <= chars.length - size; i += 1) {
        tokens.add(chars.slice(i, i + size).join(''))
      }
    }
  }
  return [...tokens]
}

export function stripKoreanParticle(word: string): string {
  for (const suffix of KOREAN_PARTICLE_SUFFIXES) {
    if (word.length > suffix.length + 1 && word.endsWith(suffix)) {
      return word.slice(0, -suffix.length)
    }
  }
  return word
}

export type Bm25SearchResult = {
  /** Index of the document in the array passed to the constructor */
  index: number
  /** Raw BM25 score (unbounded, > 0) */
  score: number
}

/** Per-document term frequencies + token length; the unit the index stores. */
type DocStats = { termFreq: Map<string, number>; length: number }

/**
 * Serializable form of {@link DocStats} persisted alongside the lexical index
 * so it can be rebuilt without re-reading or re-tokenizing the vault.
 */
export type TermFreqDoc = { termFreq: Record<string, number>; length: number }

function tokenizeToStats(text: string): DocStats {
  const tokens = tokenize(text)
  const termFreq = new Map<string, number>()
  for (const token of tokens) {
    termFreq.set(token, (termFreq.get(token) ?? 0) + 1)
  }
  return { termFreq, length: tokens.length }
}

/**
 * Tokenize indexable text into a serializable term-frequency map. Callers
 * persist the result so a saved index can be restored via
 * {@link Bm25Index.fromTermFreqs} without re-tokenizing the document body.
 */
export function computeTermFreq(text: string): TermFreqDoc {
  const { termFreq, length } = tokenizeToStats(text)
  return { termFreq: Object.fromEntries(termFreq), length }
}

/**
 * One version of an index. All versions share one store that only grows, so
 * {@link change} costs the size of the change and an older version still
 * answers as before.
 */
export class Bm25Index {
  private static readonly K1 = 1.2
  private static readonly B = 0.75

  private store = {
    docLengths: [] as number[],
    /** The version that removed each document; 0 when none did. */
    removedAt: [] as number[],
    /** Per term `[doc, tf, doc, tf, …]`: far smaller than one object each. */
    postings: new Map<string, number[]>(),
    version: 0,
  }
  private docCount = 0
  private live = 0
  private totalLength = 0
  private version = 0

  constructor(documents: string[] = []) {
    for (const document of documents) {
      const { termFreq, length } = tokenizeToStats(document)
      this.append(termFreq, length)
    }
  }

  /**
   * Build an index from pre-tokenized documents, skipping (re-)tokenization of
   * raw text. Document order maps 1:1 to the array passed in, so `search`
   * results' `index` addresses that same array (e.g. the persisted snapshot's
   * document list).
   */
  static fromTermFreqs(docs: TermFreqDoc[]): Bm25Index {
    const index = new Bm25Index()
    for (const doc of docs) {
      index.append(Object.entries(doc.termFreq), doc.length)
    }
    return index
  }

  static async fromTermFreqsSliced(
    docs: TermFreqDoc[],
    options: { budgetMs?: number; yieldFn?: () => Promise<void> } = {},
  ): Promise<Bm25Index> {
    const index = new Bm25Index()
    const budget = options.budgetMs ?? 8
    const yieldFn =
      options.yieldFn ??
      (() =>
        new Promise<void>((resolve) => runtimeTimers.setTimeout(resolve, 0)))
    let started = Date.now()
    for (const doc of docs) {
      index.append(Object.entries(doc.termFreq), doc.length)
      if (Date.now() - started >= budget) {
        await yieldFn()
        started = Date.now()
      }
    }
    return index
  }

  private append(terms: Iterable<[string, number]>, length: number): void {
    const number = this.docCount++
    this.live++
    this.totalLength += length
    this.store.docLengths.push(length)
    this.store.removedAt.push(0)
    for (const [term, tf] of terms) {
      let list = this.store.postings.get(term)
      if (!list) {
        list = []
        this.store.postings.set(term, list)
      }
      list.push(number, tf)
    }
  }

  /** Documents this version knows, counting removed ones. */
  get size(): number {
    return this.docCount
  }

  get liveCount(): number {
    return this.live
  }

  private isLive(doc: number): boolean {
    const removed = this.store.removedAt[doc]
    return removed === 0 || removed > this.version
  }

  /** Live documents that contain the term. */
  documentFrequency(term: string): number {
    const list = this.store.postings.get(term)
    if (!list) return 0
    if (
      this.live === this.docCount &&
      this.docCount === this.store.docLengths.length
    )
      return list.length / 2
    let count = 0
    for (let i = 0; i < list.length && list[i] < this.docCount; i += 2) {
      if (this.isLive(list[i])) count++
    }
    return count
  }

  /**
   * The next version: without the `removed` documents (numbers that are not
   * live are ignored) and with the `added` ones, numbered from {@link size}.
   */
  change(removed: Iterable<number>, added: Iterable<TermFreqDoc>): Bm25Index {
    if (this.version !== this.store.version)
      throw new Error('Cannot change an older view')
    const next = new Bm25Index()
    next.store = this.store
    next.version = ++this.store.version
    next.docCount = this.docCount
    next.live = this.live
    next.totalLength = this.totalLength
    let changed = false
    for (const doc of removed) {
      if (
        !Number.isInteger(doc) ||
        doc < 0 ||
        doc >= next.docCount ||
        !next.isLive(doc)
      )
        continue
      next.store.removedAt[doc] = next.version
      next.live--
      changed = true
    }
    if (changed) {
      // Preserve the builder's addition order, including non-finite lengths.
      next.totalLength = 0
      for (let doc = 0; doc < next.docCount; doc++) {
        if (next.isLive(doc)) next.totalLength += next.store.docLengths[doc]
      }
    }
    for (const doc of added) {
      next.append(Object.entries(doc.termFreq), doc.length)
    }
    return next
  }

  /**
   * Returns documents with a positive BM25 score for the query,
   * sorted by score in descending order.
   */
  search(query: string): Bm25SearchResult[] {
    const docCount = this.docCount
    if (this.live === 0) {
      return []
    }

    const queryTerms = [...new Set(tokenize(query))]
    const { docLengths, postings } = this.store
    const hasRemoved = this.live < docCount
    const avgDocLength = this.totalLength / this.live
    // Posting docs are integers in [0, docCount) (see the builders), so dense
    // typed arrays replace the Map; `order` keeps first-touch order.
    const scores = new Float64Array(docCount)
    const seen = new Uint8Array(docCount)
    const order: number[] = []
    for (const term of queryTerms) {
      const list = postings.get(term)
      if (!list) {
        continue
      }
      const df = this.documentFrequency(term)
      const idf = Math.log(1 + (this.live - df + 0.5) / (df + 0.5))
      for (let i = 0; i < list.length; i += 2) {
        const doc = list[i]
        if (doc >= docCount) break
        if (hasRemoved && !this.isLive(doc)) continue
        const tf = list[i + 1]
        const lengthNorm =
          1 -
          Bm25Index.B +
          Bm25Index.B * (avgDocLength > 0 ? docLengths[doc] / avgDocLength : 1)
        const contribution =
          (idf * (tf * (Bm25Index.K1 + 1))) / (tf + Bm25Index.K1 * lengthNorm)
        if (!seen[doc]) {
          seen[doc] = 1
          order.push(doc)
        }
        scores[doc] = scores[doc] + contribution
      }
    }

    const results: Bm25SearchResult[] = []
    for (const index of order) {
      const score = scores[index]
      if (score > 0) {
        results.push({ index, score })
      }
    }
    results.sort((a, b) => b.score - a.score)
    return results
  }
}
