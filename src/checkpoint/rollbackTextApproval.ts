import { rollbackPathKey } from './rollbackPathKey'
import type { ApproveTextRollback } from './TextRollbackGuard'

export function rollbackTextApproval(
  approve: ApproveTextRollback,
  allowUnchanged: boolean,
): ApproveTextRollback {
  if (!allowUnchanged) return approve
  const asked = new Set<string>()
  return (request) => {
    const keys = request.paths.map(({ path }) => rollbackPathKey(path))
    if (
      request.paths.every(
        ({ changedAfterApply }) => changedAfterApply === false,
      ) &&
      keys.every((path) => !asked.has(path))
    )
      return Promise.resolve(true)
    for (const path of keys) asked.add(path)
    return approve(request)
  }
}
