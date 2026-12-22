import { z } from 'zod'

import { ChatGptPlanError } from './chatGptErrors'

export const CHAT_GPT_SECRET_ID = 'verbex-chatgpt-plan'

const sessionSchema = z.object({
  id: z.string().min(1),
  idToken: z.string().min(1),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1).optional(),
  expiresAt: z.number(),
  obtainedAt: z.number(),
  scopes: z.array(z.string()),
})

const recordSchema = z.object({
  version: z.literal(1),
  hostId: z.string().min(1),
  welcomed: z.boolean().optional(),
  activeClientId: z.string().optional(),
  accounts: z.array(
    z.object({
      clientId: z.string().min(1),
      subject: z.string().min(1),
      email: z.string().optional(),
      session: sessionSchema.optional(),
    }),
  ),
})

export type ChatGptRecord = z.infer<typeof recordSchema>
export type ChatGptSecrets = {
  get(id: string): string | null
  set(id: string, value: string): void
}

export function readChatGptRecord(
  secrets: ChatGptSecrets,
): ChatGptRecord | null {
  return inspectChatGptRecord(secrets).record
}

export function inspectChatGptRecord(secrets: ChatGptSecrets): {
  record: ChatGptRecord | null
  unreadable: boolean
} {
  try {
    const raw = secrets.get(CHAT_GPT_SECRET_ID)
    if (raw === null) return { record: null, unreadable: false }
    const parsed = recordSchema.safeParse(JSON.parse(raw) as unknown)
    return parsed.success
      ? { record: parsed.data, unreadable: false }
      : { record: null, unreadable: true }
  } catch {
    return { record: null, unreadable: true }
  }
}

export function writeChatGptRecord(
  secrets: ChatGptSecrets,
  record: ChatGptRecord,
): void {
  try {
    secrets.set(CHAT_GPT_SECRET_ID, JSON.stringify(record))
  } catch {
    throw new ChatGptPlanError('request_failed')
  }
}
