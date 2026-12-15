import { assertWorkActive } from '../runtime/PluginRuntimeLifecycle'

import { prepareAgentProviderTools } from './prepareAgentProviderTools'
import {
  type ReexposureResult,
  failed,
  reexposureProblem,
} from './reexposureCheck'
import type { ExposureRefusal } from './toolExposureRefusal'

type Prepared = Awaited<ReturnType<typeof prepareAgentProviderTools>>
type Input = Parameters<typeof prepareAgentProviderTools>[1]

export function createReexposeTool(
  ports: Parameters<typeof prepareAgentProviderTools>[0],
  input: Input,
  simple: boolean,
  toolsEnabled: boolean,
  get: () => Prepared,
  set: (prepared: Prepared) => void,
) {
  const attempts = new Map<string, Promise<ReexposureResult>>()
  const failedNames: string[] = []
  const names: string[] = []
  let pending = Promise.resolve()
  return (name: string, reason: ExposureRefusal = 'not_exposed') => {
    const previous = attempts.get(name)
    if (previous)
      return previous.then(
        (r): ReexposureResult =>
          r.status === 'added' ? { status: 'already_exposed' } : r,
      )
    const attempt = pending
      .then(async (): Promise<ReexposureResult> => {
        assertWorkActive(input.signal)
        if (reason !== 'not_exposed') return failed(reason)
        const current = get()
        const snapshot = current.providerSnapshot
        if (!snapshot?.observations) return failed('preparation_failed')
        if (snapshot.toolNames.includes(name))
          return { status: 'already_exposed' }
        try {
          const next = await prepareAgentProviderTools(
            ports,
            {
              ...input,
              reexpose: {
                names: [...names, name],
                failedNames: [...failedNames],
                observations: snapshot.observations,
                providerTurnId: current.providerTurnId,
                snapshot,
                budget: current.budgetDecision,
              },
            },
            simple,
            toolsEnabled,
          )
          assertWorkActive(input.signal)
          const problem = reexposureProblem(current, next, name)
          if (problem) return failed(problem)
          names.push(name)
          set(next)
          return { status: 'added' }
        } catch {
          assertWorkActive(input.signal)
          return failed('preparation_failed')
        }
      })
      .then(async (ok) => {
        if (ok.status === 'not_added') {
          failedNames.push(name)
          const current = get()
          if (current.visibleNames?.includes(name)) {
            const updated = await current.withoutFailedTools(failedNames)
            assertWorkActive(input.signal)
            set({ ...current, ...updated })
          }
        }
        return ok
      })
    attempts.set(name, attempt)
    pending = attempt.then(
      () => undefined,
      () => undefined,
    )
    return attempt
  }
}
