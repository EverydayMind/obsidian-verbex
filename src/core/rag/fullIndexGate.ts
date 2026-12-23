/** A run the engine is about to start on its own, before it changes anything. */
export type FullRunPlan = {
  /** `embeddingDestination(...).key` of the model that will read the files. */
  target: string
  modelId: string
  files: number
  bytes: number
  /** Files the index should hold when complete. */
  total: number
  /** No vector of this model exists yet. */
  empty: boolean
  source: 'automatic' | 'manual'
}

/** Below this, a run is the everyday update of a few changed notes. */
export const MIN_FULL_RUN_FILES = 5

export function isFullRun(plan: Pick<FullRunPlan, 'files' | 'total'>): boolean {
  return plan.files >= MIN_FULL_RUN_FILES && plan.files * 2 >= plan.total
}

export class FullIndexApprovalRequiredError extends Error {
  constructor() {
    super('Indexing the whole vault needs approval')
    this.name = 'FullIndexApprovalRequiredError'
  }
}
