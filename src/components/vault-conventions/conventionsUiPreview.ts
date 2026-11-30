import { type App, TFile } from 'obsidian'

import { resolveConfiguredContextMode } from '../../context/contextPolicy'
import { modelInputBudget } from '../../context/modelContextBudgets'
import { resolveChatModelId } from '../../core/llm/modelSelection'
import type { VaultConventionsService } from '../../core/vault-conventions/VaultConventionsService'
import type { VerbexSettings } from '../../settings/schema/setting.types'
import { PromptLevel } from '../../types/prompt-level.types'

export type ConventionsPreview = {
  text: string | null
  inputBudget: number
  /** A note path was typed but did not resolve to a file. */
  noteNotFound: boolean
}

/**
 * Builds the layer with the same service call a chat request makes, using the
 * current chat model's input budget. No model is called.
 */
export async function buildConventionsPreview(input: {
  app: App
  service: Pick<VaultConventionsService, 'buildLayer'>
  settings: VerbexSettings
  request: string
  notePath: string
}): Promise<ConventionsPreview> {
  const { app, service, settings, request, notePath } = input
  // Same model resolution and context mode the chat request uses.
  const { modelId } = resolveChatModelId({ settings })
  const model = settings.chatModels.find(
    (candidate) => candidate.id === modelId,
  )
  const inputBudget = modelInputBudget(settings, model)
  const path = notePath.trim()
  const found = path ? app.vault.getAbstractFileByPath(path) : null
  const file = found instanceof TFile && found.extension === 'md' ? found : null
  const layer = await service.buildLayer({
    settings,
    request,
    currentFile: file,
    inputBudget,
    simple: model?.promptLevel === PromptLevel.Simple,
    contextOff: resolveConfiguredContextMode(settings.verbex.context) === 'off',
  })
  return { text: layer.text, inputBudget, noteNotFound: Boolean(path && !file) }
}
