import { PLAN_PROVIDER_TYPES } from '../constants'
import { type ChatModel, chatModelSchema } from '../types/chat-model.types'
import { type LLMProvider, llmProviderSchema } from '../types/provider.types'

import type { VerbexSettings } from './schema/setting.types'

/**
 * An older version resets every provider and model when one row has a type it
 * does not know. Rows of the newer plan types are therefore saved under their
 * own key, which an older version ignores.
 */
const KEY = 'planRows'

/** `at` is the position in the full list. */
type Row<T> = { at: number; row: T }
/** `stored` is what older versions see in place of the plan model. */
type Choice = { model: string; stored: string }
type PlanRows = {
  providers: Row<LLMProvider>[]
  chatModels: Row<ChatModel>[]
  choices: Record<string, Choice>
}

type Entry = Record<string, unknown>
const isEntry = (value: unknown): value is Entry =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const isPlanType = (type: string) =>
  PLAN_PROVIDER_TYPES.some((planType) => planType === type)

function split<T>(
  rows: readonly T[],
  isPlan: (row: T) => boolean,
): { kept: T[]; moved: Row<T>[] } {
  const kept: T[] = []
  const moved: Row<T>[] = []
  rows.forEach((row, at) =>
    isPlan(row) ? moved.push({ at, row }) : kept.push(row),
  )
  return { kept, moved }
}

/** The form written to disk. Returns the same object when no row is moved. */
export function toStoredSettings(
  settings: VerbexSettings,
): VerbexSettings & { [KEY]?: PlanRows } {
  const providers = split(settings.providers, ({ type }) => isPlanType(type))
  const chatModels = split(settings.chatModels, ({ providerType }) =>
    isPlanType(providerType),
  )
  if (!providers.moved.length && !chatModels.moved.length) return settings

  const planModels = new Set(chatModels.moved.map(({ row }) => row.id))
  const stored =
    chatModels.kept.find(({ enable }) => enable !== false)?.id ?? ''
  const choices: Record<string, Choice> = {}
  const choose = <T extends string | undefined>(key: string, model: T) => {
    if (model === undefined || !planModels.has(model)) return model
    choices[key] = { model, stored }
    return stored
  }
  return {
    ...settings,
    providers: providers.kept,
    chatModels: chatModels.kept,
    chatModelId: choose('chatModelId', settings.chatModelId) ?? '',
    applyModelId: choose('applyModelId', settings.applyModelId) ?? '',
    modelAliases: Object.fromEntries(
      Object.entries(settings.modelAliases).map(([alias, model]) => [
        alias,
        choose(`alias:${alias}`, model),
      ]),
    ),
    [KEY]: {
      providers: providers.moved,
      chatModels: chatModels.moved,
      choices,
    },
  }
}

function join(
  rows: unknown,
  moved: unknown,
  accept: (row: unknown) => { id: string } | undefined,
): unknown[] {
  const joined: unknown[] = Array.isArray(rows) ? [...(rows as unknown[])] : []
  const used = new Set(
    joined.flatMap((row) => (isEntry(row) ? [String(row.id)] : [])),
  )
  if (!Array.isArray(moved)) return joined
  for (const entry of moved as unknown[]) {
    const row = isEntry(entry) ? accept(entry.row) : undefined
    if (!row || used.has(row.id)) continue
    used.add(row.id)
    const at = isEntry(entry) ? Number(entry.at) : joined.length
    joined.splice(Number.isInteger(at) && at >= 0 ? at : joined.length, 0, row)
  }
  return joined
}

/** Reverses toStoredSettings; anything that cannot be read is left out. */
export function fromStoredSettings(raw: unknown): unknown {
  if (!isEntry(raw) || !isEntry(raw[KEY])) return raw
  const { [KEY]: plan, ...rest } = raw
  if (!isEntry(plan)) return rest

  const providers = join(rest.providers, plan.providers, (row) => {
    const { data } = llmProviderSchema.safeParse(row)
    return data && isPlanType(data.type) ? data : undefined
  })
  const planProviders = new Set(
    providers.flatMap((row) =>
      isEntry(row) && isPlanType(String(row.type)) ? [row.id] : [],
    ),
  )
  const chatModels = join(rest.chatModels, plan.chatModels, (row) => {
    const { data } = chatModelSchema.safeParse(row)
    return data && planProviders.has(data.providerId) ? data : undefined
  })
  const known = new Set(
    chatModels.flatMap((row) => (isEntry(row) ? [row.id] : [])),
  )
  const choices = isEntry(plan.choices) ? plan.choices : {}
  // An older version may have picked another model meanwhile; that one stays.
  const restore = (key: string, current: unknown) => {
    const choice = choices[key]
    return isEntry(choice) &&
      current === choice.stored &&
      known.has(choice.model)
      ? choice.model
      : current
  }
  return {
    ...rest,
    providers,
    chatModels,
    chatModelId: restore('chatModelId', rest.chatModelId),
    applyModelId: restore('applyModelId', rest.applyModelId),
    ...(isEntry(rest.modelAliases)
      ? {
          modelAliases: Object.fromEntries(
            Object.entries(rest.modelAliases).map(([alias, model]) => [
              alias,
              restore(`alias:${alias}`, model),
            ]),
          ),
        }
      : {}),
  }
}
