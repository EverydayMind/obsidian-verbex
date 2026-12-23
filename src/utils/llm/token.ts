import { Tiktoken, type TiktokenBPE } from 'js-tiktoken/lite'

import { runtimeTimers } from '../../platform/runtime'

// TODO: Replace js-tiktoken with tiktoken library for better performance
// Note: tiktoken uses WebAssembly, requiring esbuild configuration

// Token counting across Verbex uses exactly two functions, with distinct roles:
//   - estimateTokens (utils/llm/estimateTokens.ts): synchronous, CJK-aware,
//     intentionally conservative (over-counts). Use for budget packing and
//     "does this fit?" short-circuits where under-counting risks an overflow.
//   - tokenCount (here): exact, asynchronous. Use only where precision matters.
// There is no third char/length heuristic any more — a previous one under-counted
// CJK by ~3-4x and could mis-judge a Korean document as within budget.
//
// tokenCount uses cl100k_base. Counts for models with another tokenizer are
// approximate; use estimateTokens for conservative budget checks.

// The rank table is supplied by the runtime resource loader so the full
// cl100k_base literal is not parsed while main.js is evaluated.
let ranksLoader: (() => Promise<TiktokenBPE>) | null = null
let encoderPromise: Promise<Tiktoken> | null = null
let ranksGeneration = 0

/** Changes whenever cached exact counts must be recomputed. */
export const tokenizerRanksGeneration = (): number => ranksGeneration

export function registerTokenizerRanksLoader(
  loader: (() => Promise<TiktokenBPE>) | null,
): void {
  ranksLoader = loader
  encoderPromise = null
  ranksGeneration++
  recentCounts.clear()
}

async function getEncoder(): Promise<Tiktoken> {
  if (!encoderPromise) {
    if (!ranksLoader) {
      throw new Error('Verbex tokenizer: ranks loader not registered')
    }
    encoderPromise = ranksLoader().then((ranks) => new Tiktoken(ranks))
    // A missing/corrupt runtime resource must be retryable after repair.
    encoderPromise.catch(() => {
      encoderPromise = null
    })
  }
  return encoderPromise
}

const SLICE_CHARS = 4_000
const SLICE_MS = 24
const REMEMBER_MIN_CHARS = 200
const REMEMBER_SLICES = 512

/**
 * Counts of recent slices. One request counts the same tool definitions and
 * history several times, and the next step of the turn counts them again.
 */
const recentCounts = new Map<string, number>()

function remembered(
  text: string,
  mode: 'strict' | 'plain',
  count: (slice: string) => number,
): number {
  if (text.length < REMEMBER_MIN_CHARS) return count(text)
  const key = `${mode}:${text}`
  const tokens = recentCounts.get(key) ?? count(text)
  recentCounts.delete(key)
  recentCounts.set(key, tokens)
  if (recentCounts.size > REMEMBER_SLICES)
    recentCounts.delete(recentCounts.keys().next().value as string)
  return tokens
}

/**
 * Counts long texts in slices and lets the window respond in between; a folder
 * of notes in one tool result used to block it for more than a second. No
 * cl100k_base token continues from a letter or digit into a space, so the
 * slices add up to the exact count of the whole text.
 */
async function countInSlices(
  text: string,
  mode: 'strict' | 'plain',
  encode: (slice: string) => number,
): Promise<number> {
  const count = (slice: string) => remembered(slice, mode, encode)
  if (text.length <= SLICE_CHARS * 2) return count(text)
  const boundary = /[\p{L}\p{N}](?= )/gu
  let total = 0
  let start = 0
  let began = Date.now()
  while (start < text.length) {
    boundary.lastIndex = start + SLICE_CHARS
    const end =
      boundary.lastIndex < text.length && boundary.test(text)
        ? boundary.lastIndex
        : text.length
    total += count(text.slice(start, end))
    start = end
    if (start < text.length && Date.now() - began >= SLICE_MS) {
      await new Promise<void>((resolve) => runtimeTimers.setTimeout(resolve, 0))
      began = Date.now()
    }
  }
  return total
}

// Caution: tokenCount is computationally expensive for large inputs.
// Frequent use, especially on large files, may significantly impact performance.
// Prefer estimateTokens for hot-loop budget checks and reserve this for
// the boundary cases that require an exact count.
export async function tokenCount(text: string): Promise<number> {
  const encoder = await getEncoder()
  return countInSlices(text, 'strict', (slice) => encoder.encode(slice).length)
}

/**
 * Exact cl100k_base count that treats special-token look-alikes
 * (e.g. `<|endoftext|>`) as plain text instead of throwing.
 */
export async function tokenCountPlainText(text: string): Promise<number> {
  const encoder = await getEncoder()
  return countInSlices(
    text,
    'plain',
    (slice) => encoder.encode(slice, [], []).length,
  )
}
