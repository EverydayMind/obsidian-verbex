import { randomUUID } from '../../../platform/node/api'
import { OAuthCallbackDeclinedError } from '../../mcp/oauthLoopback'

import type { ChatGptPlanAccess } from './chatGptAccess'
import { waitForChatGptWork, withChatGptLock } from './chatGptConnectionLock'
import type { ChatGptLocks } from './chatGptConnectionLock'
import { ChatGptPlanError } from './chatGptErrors'
import type { ChatGptHttp } from './chatGptOAuth'
import {
  inspectChatGptRecord,
  readChatGptRecord,
  writeChatGptRecord,
} from './chatGptRecord'
import type { ChatGptRecord, ChatGptSecrets } from './chatGptRecord'
import {
  ChatGptSessionAccess,
  activeChatGptAccount,
  chatGptPlanAllowed,
  chatGptSessionLive,
} from './chatGptSessionAccess'
import { connectChatGptAccount } from './chatGptSignIn'

export type { ChatGptHttp, ChatGptHttpResponse } from './chatGptOAuth'

export type ChatGptAccountView = {
  clientId: string
  email?: string
  active: boolean
  signedIn: boolean
  planAllowed: boolean
}
export type ChatGptConnectionView = {
  accounts: ChatGptAccountView[]
  signingIn: boolean
  welcomed: boolean
}

type SignInOptions = { clientId?: string; allowPlan?: boolean }
type SignInResult = 'connected' | 'plan_not_allowed' | 'cancelled' | 'declined'

export class ChatGptConnection {
  readonly access: ChatGptPlanAccess
  private readonly sessionAccess: ChatGptSessionAccess
  private readonly now: () => number
  private readonly listeners = new Set<() => void>()
  private attempt?: AbortController
  private pendingClientId?: string
  private disposed = false

  constructor(
    private readonly deps: {
      secrets: ChatGptSecrets
      request: ChatGptHttp
      openBrowser: (url: string) => void
      now?: () => number
      locks?: ChatGptLocks
    },
  ) {
    this.now = () => {
      try {
        return (deps.now ?? Date.now)()
      } catch {
        throw new ChatGptPlanError('request_failed')
      }
    }
    this.sessionAccess = new ChatGptSessionAccess({
      now: this.now,
      read: () => this.read(),
      save: (record) => this.save(record),
      request: deps.request,
      locked: (work) => withChatGptLock(deps.locks, work),
      disposed: () => this.disposed,
    })
    this.access = this.sessionAccess
  }

  view(): ChatGptConnectionView {
    const record = this.read()
    const now = this.now()
    return {
      accounts:
        record?.accounts.map(({ clientId, email, session }) => {
          const signedIn = chatGptSessionLive(session, now)
          return {
            clientId,
            email,
            active: clientId === record.activeClientId,
            signedIn,
            planAllowed: signedIn && chatGptPlanAllowed(session),
          }
        }) ?? [],
      signingIn: this.attempt !== undefined,
      welcomed: record?.welcomed ?? false,
    }
  }

  subscribe(listener: () => void): () => void {
    if (this.disposed) return () => {}
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async signIn(options: SignInOptions = {}): Promise<SignInResult> {
    if (this.disposed) return 'cancelled'
    this.attempt?.abort()
    this.releaseHold()
    const attempt = new AbortController()
    this.attempt = attempt
    this.notify()
    try {
      return await waitForChatGptWork(
        this.connect(options, attempt.signal),
        attempt.signal,
      )
    } catch (error) {
      if (attempt.signal.aborted) return 'cancelled'
      if (error instanceof OAuthCallbackDeclinedError) return 'declined'
      if (error instanceof ChatGptPlanError) throw error
      throw new ChatGptPlanError('sign_in_failed')
    } finally {
      if (this.attempt === attempt) {
        this.attempt = undefined
        this.notify()
      }
    }
  }

  cancelSignIn(): void {
    this.attempt?.abort()
  }

  useAccount(clientId: string): Promise<boolean> {
    return withChatGptLock(this.deps.locks, async () => {
      const record = this.read()
      const account = record?.accounts.find(
        (entry) => entry.clientId === clientId,
      )
      if (
        !record ||
        !account ||
        !chatGptSessionLive(account.session, this.now())
      )
        return false
      if (record.activeClientId !== clientId) {
        account.session.id = randomUUID()
        record.activeClientId = clientId
        this.releaseHold()
        this.save(record)
      }
      return true
    })
  }

  signOut(): Promise<{ revoked: boolean }> {
    this.cancelSignIn()
    return withChatGptLock(this.deps.locks, async () => {
      const account = activeChatGptAccount(this.read())
      this.releaseHold()
      const revoked = account
        ? await this.sessionAccess.disconnect(account)
        : true
      return { revoked }
    })
  }

  /** Removes the registration. `revoked` is as for signOut(). */
  forget(clientId: string): Promise<{ revoked: boolean }> {
    return withChatGptLock(this.deps.locks, async () => {
      const account = this.read()?.accounts.find(
        (entry) => entry.clientId === clientId,
      )
      if (!account) return { revoked: true }
      const revoked = await this.sessionAccess.disconnect(account)
      const record = this.read()
      if (!record) return { revoked }
      record.accounts = record.accounts.filter(
        (entry) => entry.clientId !== clientId,
      )
      if (record.activeClientId === clientId) {
        delete record.activeClientId
        this.releaseHold()
      }
      this.save(record)
      return { revoked }
    })
  }

  markWelcomed(): Promise<void> {
    return withChatGptLock(this.deps.locks, async () => {
      const record = this.read()
      if (!record || record.welcomed) return
      record.welcomed = true
      this.save(record)
    })
  }

  releaseHold(): void {
    this.sessionAccess.releaseHold()
  }

  dispose(): void {
    this.disposed = true
    this.listeners.clear()
    this.cancelSignIn()
  }

  private async connect(
    options: SignInOptions,
    signal: AbortSignal,
  ): Promise<SignInResult> {
    // Used once: a registration that fails again must not block a new one.
    const pendingClientId = this.pendingClientId
    this.pendingClientId = undefined
    const connected = await connectChatGptAccount({
      request: this.deps.request,
      openBrowser: this.deps.openBrowser,
      now: this.now,
      signal,
      clientId: options.clientId ?? pendingClientId,
      savedClientRequired: options.clientId !== undefined,
      allowPlan: options.allowPlan,
      rememberClient: (id) => {
        this.pendingClientId = id
      },
      inspect: () => inspectChatGptRecord(this.deps.secrets),
      save: (record) => this.save(record),
      locked: (work) => withChatGptLock(this.deps.locks, work),
    })
    this.releaseHold()
    return connected.planAllowed ? 'connected' : 'plan_not_allowed'
  }

  private read() {
    return readChatGptRecord(this.deps.secrets)
  }

  private save(record: ChatGptRecord) {
    writeChatGptRecord(this.deps.secrets, record)
    this.notify()
  }

  private notify() {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch {
        // A UI subscriber cannot change the outcome of a credential write.
      }
    }
  }
}
