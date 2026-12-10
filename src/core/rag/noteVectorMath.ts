export type CachedNoteVectors = {
  mtime: number
  rows: number
  q: Int8Array
  scale: Float32Array
}

export type ParsedQuantizedRow = {
  q: Int8Array
  scale: number
}

export type ScoredCandidate = {
  path: string
  score: number
  entry: CachedNoteVectors
}

/**
 * Parses a pgvector text literal (`[a,b,...]`) directly into a unit-normalized
 * Int8-quantized row (`scale = max|x| / 127`). Returns `null` on missing text,
 * dimension mismatch, non-finite values, or zero norm.
 */
export function parseAndQuantizeVector(
  text: string | null,
  dimension: number,
  scratch?: Float32Array,
): ParsedQuantizedRow | null {
  const q = new Int8Array(dimension > 0 ? dimension : 0)
  const scale = parseAndQuantizeInto(text, dimension, q, 0, scratch)
  return scale === null ? null : { q, scale }
}

/**
 * Same as `parseAndQuantizeVector` but writes the quantized row directly into
 * `out[outOffset .. outOffset + dimension)` and returns only the scale.
 * `out` is left untouched when the row is rejected (`null`).
 */
export function parseAndQuantizeInto(
  text: string | null,
  dimension: number,
  out: Int8Array,
  outOffset: number,
  scratch?: Float32Array,
): number | null {
  if (typeof text !== 'string' || dimension <= 0) return null
  const trimmed = text.trim()
  if (
    trimmed.length < 3 ||
    trimmed.charCodeAt(0) !== 91 || // '['
    trimmed.charCodeAt(trimmed.length - 1) !== 93 // ']'
  ) {
    return null
  }
  const buf =
    scratch && scratch.length === dimension
      ? scratch
      : new Float32Array(dimension)
  const end = trimmed.length - 1
  let pos = 1
  let idx = 0
  let normSq = 0

  while (pos <= end) {
    const comma = trimmed.indexOf(',', pos)
    const tokenEnd = comma === -1 || comma > end ? end : comma
    const raw = trimmed.slice(pos, tokenEnd).trim()
    if (raw.length === 0) return null
    const val = Number(raw)
    if (!Number.isFinite(val)) return null
    if (idx >= dimension) return null
    buf[idx] = val
    normSq += val * val
    idx += 1
    if (comma === -1 || comma >= end) break
    pos = comma + 1
  }

  if (idx !== dimension || !(normSq > 0) || !Number.isFinite(normSq)) {
    return null
  }

  const invNorm = 1 / Math.sqrt(normSq)
  let maxAbs = 0
  for (let i = 0; i < dimension; i += 1) {
    const normalized = buf[i] * invNorm
    buf[i] = normalized
    const abs = normalized < 0 ? -normalized : normalized
    if (abs > maxAbs) maxAbs = abs
  }
  if (!(maxAbs > 0) || !Number.isFinite(maxAbs)) {
    return null
  }

  const scale = maxAbs / 127
  for (let i = 0; i < dimension; i += 1) {
    let quantized = Math.round(buf[i] / scale)
    if (quantized > 127) quantized = 127
    else if (quantized < -127) quantized = -127
    out[outOffset + i] = quantized
  }
  return scale
}

export function normalizeQueryVector(
  vector: readonly number[],
  dimension: number,
): Float32Array | null {
  if (dimension <= 0 || vector.length !== dimension) return null
  let normSq = 0
  for (let i = 0; i < dimension; i += 1) {
    const val = vector[i]
    if (!Number.isFinite(val)) return null
    normSq += val * val
  }
  if (!(normSq > 0) || !Number.isFinite(normSq)) return null
  const invNorm = 1 / Math.sqrt(normSq)
  const out = new Float32Array(dimension)
  for (let i = 0; i < dimension; i += 1) {
    out[i] = vector[i] * invNorm
  }
  return out
}

export function compareCandidates(
  a: ScoredCandidate,
  b: ScoredCandidate,
): number {
  if (a.score !== b.score) return b.score - a.score
  return a.path.localeCompare(b.path)
}

/**
 * In-place 3-way Quickselect: partitions `arr[left..right)` so `arr[left..kEnd)`
 * holds the top `kEnd - left` candidates according to `compareCandidates`.
 */
export function partialSelectTopK(
  arr: ScoredCandidate[],
  left: number,
  right: number,
  kEnd: number,
): void {
  if (kEnd <= left || kEnd >= right) return
  let lo = left
  let hi = right - 1
  const target = kEnd - 1
  while (lo < hi) {
    const mid = lo + ((hi - lo) >> 1)
    if (compareCandidates(arr[mid], arr[lo]) < 0) {
      const tmp = arr[lo]
      arr[lo] = arr[mid]
      arr[mid] = tmp
    }
    if (compareCandidates(arr[hi], arr[lo]) < 0) {
      const tmp = arr[lo]
      arr[lo] = arr[hi]
      arr[hi] = tmp
    }
    if (compareCandidates(arr[hi], arr[mid]) < 0) {
      const tmp = arr[mid]
      arr[mid] = arr[hi]
      arr[hi] = tmp
    }
    const pivot = arr[mid]
    let lt = lo
    let i = lo
    let gt = hi
    while (i <= gt) {
      const cmp = compareCandidates(arr[i], pivot)
      if (cmp < 0) {
        const tmp = arr[lt]
        arr[lt] = arr[i]
        arr[i] = tmp
        lt += 1
        i += 1
      } else if (cmp > 0) {
        const tmp = arr[i]
        arr[i] = arr[gt]
        arr[gt] = tmp
        gt -= 1
      } else {
        i += 1
      }
    }
    if (target < lt) {
      hi = lt - 1
    } else if (target > gt) {
      lo = gt + 1
    } else {
      return
    }
  }
}
