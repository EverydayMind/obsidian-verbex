import type { NativeProviderHost } from '../../provider/interop/NativeProviderHost'
import { toolFailed, toolSucceeded } from '../llm/toolOutcome'

import type { EvaluationCoordinator } from './EvaluationCoordinator'
import type { Input } from './evaluationJob'
import { evaluationRegistry } from './evaluationToolSchemas'

export const evaluations = new WeakMap<
  NativeProviderHost,
  EvaluationCoordinator
>()
export function isEvaluationTool(name: string) {
  return Object.hasOwn(evaluationRegistry, name)
}
export async function dispatchEvaluation(
  host: NativeProviderHost | undefined,
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
) {
  const coordinator = host && evaluations.get(host)
  const failure = (reason: string) =>
    toolFailed(JSON.stringify({ reason }), { mutationScope: 'none' })
  if (!coordinator || signal?.aborted) return failure('unavailable')
  const id = args.job_id
  if (
    name !== 'evaluation_start' &&
    !(name === 'evaluation_status' && id === undefined) &&
    (typeof id !== 'string' || !/^[a-z0-9-]+$/i.test(id))
  )
    return failure('invalid_id')
  try {
    const result =
      name === 'evaluation_start'
        ? await coordinator.start(args as Input, signal)
        : name === 'evaluation_cancel'
          ? await coordinator.cancel(id as string)
          : name === 'evaluation_resume'
            ? await coordinator.resume(
                id as string,
                args.raise_limits as { calls?: number; minutes?: number },
              )
            : await coordinator.status(id as string | undefined)
    return toolSucceeded(JSON.stringify(result), { mutationScope: 'none' })
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    return failure(
      ['missing', 'invalid_sheet', 'private_or_invalid', 'unpaired'].includes(
        code,
      )
        ? code
        : 'invalid_input',
    )
  }
}
