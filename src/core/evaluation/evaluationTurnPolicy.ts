import { documentUserRequest } from '../../provider/interop/exposureTier'
import type { NativeProviderHost } from '../../provider/interop/NativeProviderHost'

import { type State, active, resumable } from './evaluationJob'
import { evaluations } from './evaluationTools'
import { evaluationRegistry } from './evaluationToolSchemas'

export function evaluationNames(request: string, state?: State) {
  if (active(state))
    return [
      'evaluation_status',
      'evaluation_cancel',
      ...(resumable(state) ? ['evaluation_resume'] : []),
    ]
  return /평가\s*표|비교\s*평가|제안서\s*평가|채점|평가\s*의견|\b(?:evaluation|score)\s*sheets?\b|\b(?:grade|score|evaluate)\s+(?:the\s+)?proposals?\b/i.test(
    documentUserRequest(request),
  )
    ? state
      ? ['evaluation_status', 'evaluation_start']
      : ['evaluation_start']
    : []
}
export async function evaluationTurnNames(
  host: NativeProviderHost | undefined,
  request: string,
  enabled: boolean,
  excluded: Set<string>,
) {
  const coordinator = host && evaluations.get(host)
  if (coordinator) await coordinator.ready
  const allowed = enabled ? evaluationNames(request, coordinator?.state) : []
  for (const name of Object.keys(evaluationRegistry))
    if (!allowed.includes(name)) excluded.add(name)
  return allowed
}
