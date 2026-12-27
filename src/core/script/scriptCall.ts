/** Models put the program into a Markdown block now and then. */
const FENCE = /^\s*```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n?```\s*$/

export const codeOf = (value: unknown): string =>
  typeof value === 'string' ? (FENCE.exec(value)?.[1] ?? value) : ''

/** The program of a recorded call as it ran; undefined when it has none. */
export function codeOfCall(argumentsJson?: string): string | undefined {
  try {
    const args = JSON.parse(argumentsJson ?? '') as { code?: unknown } | null
    return codeOf(args?.code) || undefined
  } catch {
    return undefined
  }
}
