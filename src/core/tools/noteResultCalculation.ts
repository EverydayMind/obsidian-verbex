import { runtimeTimers } from '../../platform/runtime'

export type ResultLocation = {
  path: string
  line: number
  raw: string
  previous: string
}

export type NoteCalculationOptions = {
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

export const NOTE_RESULT_MAX_BYTES = 5 * 1024 * 1024

export function noteResultCheckpoint({ signal }: NoteCalculationOptions) {
  let lastYield = Date.now()
  return async () => {
    signal?.throwIfAborted()
    if (Date.now() - lastYield <= 16) return
    await new Promise<void>((resolve) => runtimeTimers.setTimeout(resolve, 0))
    lastYield = Date.now()
    signal?.throwIfAborted()
  }
}

export function previousNonblankLines(lines: string[]): string[] {
  let previous = ''
  return lines.map((line) => {
    const result = previous
    if (line.trim()) previous = line
    return result
  })
}
