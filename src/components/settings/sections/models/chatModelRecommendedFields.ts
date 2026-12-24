import type { DiagnosticFormFields } from '../../../../core/llm/modelDiagnostics'
import type {
  ModelProfile,
  RecommendedField,
} from '../../../../core/llm/modelProfiles'
import type { Locale } from '../../../../i18n'
import {
  EXTRA_INSTRUCTIONS_MAX_LENGTH,
  MODEL_OUTPUT_TOKENS_MAX,
  MODEL_OUTPUT_TOKENS_MIN,
} from '../../../../types/chat-model.types'

import {
  type ChatModelSettingsFormState,
  parseIntInRange,
} from './chatModelSettingsForm'

function isUnsetField<T>(
  field: RecommendedField<T>,
): field is { readonly unset: true } {
  return 'unset' in field && field.unset
}

function numberText(field: RecommendedField<number>): string {
  return isUnsetField(field) ? '' : String(field.value)
}

/** A larger value the user already set is kept. */
function raisedField(
  current: string,
  field: RecommendedField<number>,
  min: number,
  max?: number,
): string {
  if (isUnsetField(field)) return ''
  const value = parseIntInRange(current, min, max)
  return value !== undefined && value >= field.value
    ? current
    : String(field.value)
}

export type ApplyRecommendedResult = {
  nextForm: ChatModelSettingsFormState
  extraInstructionsOverflow: boolean
}

export function applyRecommendedFieldsToForm(
  form: ChatModelSettingsFormState,
  rec: DiagnosticFormFields,
  locale: Locale,
): ApplyRecommendedResult {
  const next: ChatModelSettingsFormState = { ...form }
  let extraInstructionsOverflow = false

  if (rec.supportsTools) {
    next.supportsTools = isUnsetField(rec.supportsTools)
      ? 'inherit'
      : rec.supportsTools.value
        ? 'true'
        : 'false'
  }
  if (rec.toolTurnReasoningEffort) {
    next.toolTurnReasoningEffort = isUnsetField(rec.toolTurnReasoningEffort)
      ? 'unset'
      : rec.toolTurnReasoningEffort.value
  }
  if (rec.selectionReasoningEffort) {
    next.selectionReasoningEffort = isUnsetField(rec.selectionReasoningEffort)
      ? 'unset'
      : rec.selectionReasoningEffort.value
  }
  if (rec.selectionTimeoutSec) {
    next.selectionTimeoutSec = numberText(rec.selectionTimeoutSec)
  }
  if (rec.openRouterProviderOrder) {
    next.openRouterOrder = isUnsetField(rec.openRouterProviderOrder)
      ? ''
      : rec.openRouterProviderOrder.value.join(', ')
  }
  if (rec.openRouterAllowFallbacks) {
    next.openRouterAllowFallbacks = isUnsetField(rec.openRouterAllowFallbacks)
      ? 'unset'
      : rec.openRouterAllowFallbacks.value
        ? 'true'
        : 'false'
  }
  if (rec.openRouterReasoningMaxTokens) {
    next.openRouterReasoningMaxTokens = numberText(
      rec.openRouterReasoningMaxTokens,
    )
  }
  if (rec.temperature) {
    next.temperature = numberText(rec.temperature)
  }
  if (rec.maxOutputTokens) {
    next.maxOutputTokens = raisedField(
      form.maxOutputTokens,
      rec.maxOutputTokens,
      MODEL_OUTPUT_TOKENS_MIN,
      MODEL_OUTPUT_TOKENS_MAX,
    )
  }
  if (rec.contextWindow) {
    next.contextWindow = raisedField(form.contextWindow, rec.contextWindow, 1)
  }
  if (rec.extraInstructions) {
    if (isUnsetField(rec.extraInstructions)) {
      next.extraInstructions = ''
    } else {
      const recText = rec.extraInstructions.value[locale].trim()
      const currentTrimmed = form.extraInstructions.trim()
      if (currentTrimmed === '') {
        next.extraInstructions = recText
      } else if (!form.extraInstructions.includes(recText)) {
        const combined = `${currentTrimmed}\n\n${recText}`
        if (combined.length > EXTRA_INSTRUCTIONS_MAX_LENGTH) {
          extraInstructionsOverflow = true
        } else {
          next.extraInstructions = combined
        }
      }
    }
  }

  return { nextForm: next, extraInstructionsOverflow }
}

export function applyRecommendedProfileToForm(
  form: ChatModelSettingsFormState,
  profile: ModelProfile,
  locale: Locale,
): ApplyRecommendedResult {
  return applyRecommendedFieldsToForm(form, profile.recommended, locale)
}
