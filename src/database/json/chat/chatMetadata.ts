import type { ChatConversation, ChatConversationMetadata } from './types'

export const chatMetadataOf = (
  chat: ChatConversation,
): ChatConversationMetadata => ({
  id: chat.id,
  title: chat.title,
  updatedAt: chat.updatedAt,
  schemaVersion: chat.schemaVersion,
})

/**
 * The list after these conversations were saved, the latest first. Of two
 * entries of one conversation the later one holds: another view may have
 * renamed it, or an old copy of its file may be left.
 */
export function withSavedChats(
  list: readonly ChatConversationMetadata[],
  saved: Iterable<ChatConversationMetadata>,
): ChatConversationMetadata[] {
  const entries = new Map<string, ChatConversationMetadata>()
  for (const chat of [...list, ...saved]) {
    const known = entries.get(chat.id)
    if (!known || chat.updatedAt >= known.updatedAt) entries.set(chat.id, chat)
  }
  return [...entries.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}
