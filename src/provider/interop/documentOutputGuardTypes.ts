import type { PathProblem } from './documentOutputPath'

export type UnreadableCheckpoint = {
  runId: string
  id: string
  reason: 'read_failed' | 'parse_failed' | 'schema_unsupported' | 'invalid_path'
}
export type OutputGuardResult =
  | { state: 'ready'; path: string }
  | { state: 'save_in_progress'; path: string }
  | { state: 'unresolved_commit'; path: string; sameConversation: boolean }
  | {
      state: 'checkpoint_records_unreadable'
      records: UnreadableCheckpoint[]
      listingFailed: boolean
    }
  | { state: 'output_path_unreadable'; path: string; reason: PathProblem }
  | {
      state: 'output_exists'
      path: string
      suggestedOutputPath: string
      /** A save of this path is on disk, but its restore point was never settled. */
      unsettled?: true
    }
