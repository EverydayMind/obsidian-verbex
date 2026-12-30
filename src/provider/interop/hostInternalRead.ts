import type { HostContext } from './editorActions'
import { hostReadResult } from './hostReadResult'
import type { JsonObject } from './protocol'

export { HostInternalReadError } from './hostReadResult'

/** Host-only. Callers must validate untrusted structuredContent. */
export async function hostInternalRead(
  host: HostContext,
  providerId: string,
  toolName: string,
  input: Record<string, unknown>,
  signal?: AbortSignal,
  binding?: { conversationId: string; resource(value: unknown): void },
): Promise<JsonObject> {
  const read = await hostReadResult(
    host,
    providerId,
    toolName,
    input,
    signal,
    binding,
  )
  return read.structured
}
