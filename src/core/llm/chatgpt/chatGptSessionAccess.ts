import type { ChatGptPlanAccess, ChatGptPlanToken } from './chatGptAccess'
import { waitForChatGptWork } from './chatGptConnectionLock'
import { ChatGptPlanError } from './chatGptErrors'
import {
  CHAT_GPT_PLAN_SCOPE,
  chatGptScopes,
  refreshChatGptToken,
  revokeChatGptToken,
} from './chatGptOAuth'
import type { ChatGptHttp } from './chatGptOAuth'
import type { ChatGptRecord } from './chatGptRecord'

export type ChatGptAccount = ChatGptRecord['accounts'][number]
type Session = NonNullable<ChatGptAccount['session']>
type HoldKind = Parameters<ChatGptPlanAccess['hold']>[1]

const REFRESH_MARGIN_MS = 120_000
const REFRESH_WAIT_MS = 30_000
const FRESH_TOKEN_MS = 60_000
const HOLD_MS = 60_000
const revoking = new Set<string>()

export function activeChatGptAccount(record: ChatGptRecord | null) {
  return record?.accounts.find(
    (account) => account.clientId === record.activeClientId,
  )
}

export function chatGptSessionLive(
  session: ChatGptAccount['session'],
  now: number,
): session is Session {
  return (
    !!session &&
    !revoking.has(session.id) &&
    (!!session.refreshToken || session.expiresAt > now)
  )
}

export function chatGptPlanAllowed(session: Session) {
  return session.scopes.includes(CHAT_GPT_PLAN_SCOPE)
}

function planToken(session: Session): ChatGptPlanToken {
  return { sessionId: session.id, accessToken: session.accessToken }
}

export class ChatGptSessionAccess implements ChatGptPlanAccess {
  private held?: { id: string; kind: HoldKind; until: number }
  private rejected?: { id: string; obtainedAt: number }
  private readonly refreshes = new Map<string, Promise<ChatGptPlanToken>>()

  constructor(
    private readonly deps: {
      now: () => number
      read: () => ChatGptRecord | null
      save: (record: ChatGptRecord) => void
      request: ChatGptHttp
      locked: <T>(work: () => Promise<T>) => Promise<T>
      disposed: () => boolean
    },
  ) {}

  current() {
    const session = activeChatGptAccount(this.deps.read())?.session
    if (this.deps.disposed() || !chatGptSessionLive(session, this.deps.now()))
      return null
    return { sessionId: session.id, planAllowed: chatGptPlanAllowed(session) }
  }

  async acquire(signal?: AbortSignal): Promise<ChatGptPlanToken> {
    try {
      signal?.throwIfAborted()
      const { session } = this.available()
      if (this.usableWithoutRefresh(session)) return planToken(session)
      let refresh = this.refreshes.get(session.id)
      if (!refresh) {
        refresh = this.deps
          .locked(() => this.refresh(session))
          .finally(() => {
            this.refreshes.delete(session.id)
          })
        this.refreshes.set(session.id, refresh)
      }
      const token = await waitForChatGptWork(refresh, signal, REFRESH_WAIT_MS)
      const { session: current } = this.available(token.sessionId)
      if (current.expiresAt <= this.deps.now())
        throw new ChatGptPlanError('temporarily_unavailable')
      return planToken(current)
    } catch (error) {
      // A cancelled caller must see its own abort, which is never retried.
      signal?.throwIfAborted()
      if (error instanceof ChatGptPlanError) throw error
      throw new ChatGptPlanError('request_failed')
    }
  }

  reject(token: ChatGptPlanToken): boolean {
    const current = activeChatGptAccount(this.deps.read())?.session
    if (!current) return false
    if (
      current.id !== token.sessionId ||
      current.accessToken !== token.accessToken
    )
      return true
    if (this.deps.now() - current.obtainedAt <= FRESH_TOKEN_MS) return false
    this.rejected = { id: current.id, obtainedAt: current.obtainedAt }
    return true
  }

  hold(token: ChatGptPlanToken, kind: HoldKind): void {
    if (this.current()?.sessionId !== token.sessionId) return
    this.held = { id: token.sessionId, kind, until: this.deps.now() + HOLD_MS }
  }

  releaseHold(): void {
    this.held = undefined
  }

  async disconnect(account: ChatGptAccount): Promise<boolean> {
    const session = account.session
    if (!session) return true
    revoking.add(session.id)
    try {
      const revoked =
        !!session.refreshToken &&
        (await revokeChatGptToken(
          this.deps.request,
          account.clientId,
          session.refreshToken,
        ))
      this.updateSession(account.clientId, session.id, undefined)
      return revoked
    } finally {
      revoking.delete(session.id)
    }
  }

  private available(expectedId?: string) {
    const account = activeChatGptAccount(this.deps.read())
    const session = account?.session
    const now = this.deps.now()
    if (
      this.deps.disposed() ||
      !account ||
      !chatGptSessionLive(session, now) ||
      (expectedId !== undefined && session.id !== expectedId)
    )
      throw new ChatGptPlanError('not_connected')
    if (!chatGptPlanAllowed(session))
      throw new ChatGptPlanError('plan_not_allowed')
    if (this.held?.id === session.id && this.held.until > now) {
      throw new ChatGptPlanError(this.held.kind)
    }
    return { clientId: account.clientId, session }
  }

  private wasRejected(session: Session) {
    return (
      this.rejected?.id === session.id &&
      this.rejected.obtainedAt === session.obtainedAt
    )
  }

  private usableWithoutRefresh(session: Session) {
    if (this.wasRejected(session)) return false
    return (
      session.expiresAt - this.deps.now() >
      (session.refreshToken ? REFRESH_MARGIN_MS : 0)
    )
  }

  private updateSession(
    clientId: string,
    id: string,
    replacement: ChatGptAccount['session'],
  ) {
    const record = this.deps.read()
    const account = record?.accounts.find(
      (entry) => entry.clientId === clientId,
    )
    if (!record || account?.session?.id !== id) return false
    account.session = replacement
    this.deps.save(record)
    return true
  }

  private async refresh(observed: Session): Promise<ChatGptPlanToken> {
    const { clientId, session } = this.available(observed.id)
    if (
      this.usableWithoutRefresh(session) ||
      (session.accessToken !== observed.accessToken &&
        session.expiresAt > this.deps.now() &&
        !this.wasRejected(session))
    )
      return planToken(session)
    if (!session.refreshToken) throw new ChatGptPlanError('not_connected')
    let tokens: Awaited<ReturnType<typeof refreshChatGptToken>>
    try {
      tokens = await refreshChatGptToken(
        this.deps.request,
        clientId,
        session.refreshToken,
      )
    } catch (error) {
      if (!(error instanceof ChatGptPlanError)) throw error
      if (error.kind === 'not_connected')
        this.updateSession(clientId, session.id, undefined)
      if (
        error.kind === 'temporarily_unavailable' &&
        !this.wasRejected(session) &&
        session.expiresAt > this.deps.now()
      ) {
        return planToken(session)
      }
      throw error
    }
    const obtainedAt = this.deps.now()
    const replacement = {
      ...session,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      obtainedAt,
      expiresAt: obtainedAt + tokens.expires_in * 1000,
      scopes:
        tokens.scope === undefined
          ? session.scopes
          : chatGptScopes(tokens.scope),
    }
    if (!this.updateSession(clientId, session.id, replacement))
      throw new ChatGptPlanError('not_connected')
    if (this.wasRejected(session)) this.rejected = undefined
    return planToken(replacement)
  }
}
