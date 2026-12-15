import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import {
  ChatInputBudgetError,
  type GatedChatStepInput,
  gatedChatStep,
} from '../llm/budgetGate'

export type JobCallGuard = {
  signal: AbortSignal
  budget: { beforeSend(): boolean }
  supportsRequired?: boolean
  onRequiredToolChoiceDropped?: () => void
}

export async function jobCall(
  input: JobCallGuard,
  paths: string[],
  request: GatedChatStepInput,
  onSend: () => void,
) {
  const guard = () => {
    if (input.signal.aborted) return 'cancelled'
    if (
      !paths.length ||
      paths.some(
        (p) => !p || p.split('/').some((part) => part === '..' || part === '.'),
      )
    )
      return 'invalid_source'
    if (paths.some(isAiPrivatePath)) return 'ai_private'
    return undefined
  }
  let denied = guard()
  if (denied) return denied
  try {
    return await gatedChatStep({
      ...request,
      options: { ...request.options, signal: input.signal },
      preserveResponseText: true,
      ...(input.supportsRequired
        ? {
            toolChoice: 'required',
            onRequiredToolChoiceDropped: input.onRequiredToolChoiceDropped,
          }
        : {}),
      // Runs after authorization on every transport attempt, including the 400 fallback.
      onWireMessages: () => {
        denied = guard()
        if (!denied && !input.budget.beforeSend()) denied = 'budget'
        denied ??= guard()
        if (denied) throw new DOMException(denied, 'AbortError')
        onSend()
      },
    })
  } catch (error) {
    if (input.signal.aborted) return 'cancelled'
    if (denied) return denied
    if (error instanceof ChatInputBudgetError) return 'input_budget'
    throw error
  }
}
