import type { ProviderExecutionContext } from '../../provider/providerTurnTypes'

/** What a built-in tool is told about the request it was called from. */
export type LocalCallFacts = {
  readFilesTokenLimit?: number
  /** Tools of that request; a provider snapshot lists provider tools only. */
  exposedToolNames?: readonly string[]
}
export type LocalExecutionContext = ProviderExecutionContext & LocalCallFacts

export function localReadLimit(limit: number | undefined): LocalCallFacts {
  return limit === undefined ? {} : { readFilesTokenLimit: limit }
}

export function exposedNames(
  context: LocalExecutionContext | undefined,
): readonly string[] | undefined {
  const provider = context?.snapshot?.toolNames
  const request = context?.exposedToolNames
  return provider && request ? [...provider, ...request] : (request ?? provider)
}
