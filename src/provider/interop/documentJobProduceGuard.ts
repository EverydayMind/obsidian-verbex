import { toolSucceeded } from '../../core/llm/toolOutcome'

import type { CommitPreparation } from './commitProtocol'
import type { OutputGuardResult } from './documentOutputGuard'
import { HostCommitNotStarted } from './hostInternalCommitTypes'
import type { JsonObject } from './protocol'

export const observedDocumentJob = (fact: JsonObject) =>
  toolSucceeded(JSON.stringify(fact), {
    mutationScope: 'none',
    readFacts: { completeness: 'complete' },
  })

/** Guard facts are observations, never an authorization to replace the file. */
export function guardFact(
  guard: Exclude<OutputGuardResult, { state: 'ready' }>,
): JsonObject {
  if (guard.state === 'output_exists')
    return {
      state: guard.state,
      output_exists: {
        path: guard.path,
        suggestedOutputPath: guard.suggestedOutputPath,
      },
    }
  if (guard.state === 'checkpoint_records_unreadable')
    return {
      state: guard.state,
      records: guard.records,
      listingFailed: guard.listingFailed,
    }
  if (guard.state === 'unresolved_commit')
    return {
      state: guard.state,
      path: guard.path,
      sameConversation: guard.sameConversation,
    }
  if (guard.state === 'output_path_unreadable')
    return { state: guard.state, path: guard.path, reason: guard.reason }
  return { state: guard.state, path: guard.path }
}

export class DocumentOutputBlocked extends Error {
  constructor(readonly fact: JsonObject) {
    super('Document output is no longer safe to write.')
  }
}

/** One HWPX file: a new one, or the one that still holds `before`. Provider claims cannot broaden the write. */
export function assertDerivedOutput(
  preparation: CommitPreparation,
  path: string,
  before: string | null,
): void {
  const creates = before === null
  const files = preparation.writeSet.filter((entry) => entry.kind === 'file')
  if (
    preparation.mode !== (creates ? 'create' : 'overwrite') ||
    preparation.destination !== path ||
    files.length !== 1 ||
    files[0].kind !== 'file' ||
    files[0].path !== path ||
    files[0].op !== (creates ? 'create' : 'modify') ||
    files[0].role !== 'primary' ||
    files[0].sha256Before !== before ||
    preparation.writeSet.some(
      (entry) => entry.kind === 'folder' && !path.startsWith(`${entry.path}/`),
    )
  )
    throw new HostCommitNotStarted('invalid_write_set')
}
