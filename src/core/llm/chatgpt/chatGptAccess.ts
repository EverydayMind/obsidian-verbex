import type { ChatGptPlanErrorKind } from './chatGptErrors'

export type ChatGptPlanToken = {
  accessToken: string
  /**
   * Changes when the user signs in again or switches accounts, and stays the
   * same while tokens rotate. A turn may not continue across two sessions.
   */
  sessionId: string
}

export type ChatGptPlanAccess = {
  /** The active session, without touching the network. */
  current(): { sessionId: string; planAllowed: boolean } | null
  /**
   * A token that is valid now, refreshed first if it is about to expire.
   * Aborting ends only this wait, never the refresh, and throws the abort
   * reason; every other failure is a ChatGptPlanError.
   */
  acquire(signal?: AbortSignal): Promise<ChatGptPlanToken>
  /**
   * The service answered 401 for this token. Returns true when the token was
   * dropped so that the next acquire() refreshes it; false when it was already
   * fresh, so trying again cannot help.
   */
  reject(token: ChatGptPlanToken): boolean
  /** Hold further requests of this session after the service refused them. */
  hold(
    token: ChatGptPlanToken,
    kind: Extract<ChatGptPlanErrorKind, 'usage_limit' | 'not_eligible'>,
  ): void
}

let access: ChatGptPlanAccess | null = null

/** Registered once at plugin load. A late dispose cannot clear a newer one. */
export function registerChatGptPlanAccess(next: ChatGptPlanAccess): () => void {
  access = next
  return () => {
    if (access === next) access = null
  }
}

export function chatGptPlanAccess(): ChatGptPlanAccess | null {
  return access
}

/** Signed in and allowed to use the plan. Says nothing about remaining usage. */
export function chatGptPlanReady(): boolean {
  return access?.current()?.planAllowed === true
}
