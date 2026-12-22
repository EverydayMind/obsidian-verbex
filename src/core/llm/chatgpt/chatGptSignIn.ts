import { randomUUID } from '../../../platform/node/api'
import { openOAuthCallback } from '../../mcp/oauthLoopback'

import { ChatGptPlanError } from './chatGptErrors'
import { verifyChatGptIdToken } from './chatGptIdToken'
import {
  CHAT_GPT_CALLBACK,
  chatGptCallbackClient,
  chatGptScopes,
  createChatGptAuthorization,
  exchangeChatGptCode,
} from './chatGptOAuth'
import type { ChatGptHttp } from './chatGptOAuth'
import type { ChatGptRecord, inspectChatGptRecord } from './chatGptRecord'
import { chatGptPlanAllowed } from './chatGptSessionAccess'
import type { ChatGptAccount } from './chatGptSessionAccess'

type AuthorizationOptions = {
  request: ChatGptHttp
  openBrowser: (url: string) => void
  now: () => number
  signal: AbortSignal
  hostId: string
  clientId?: string
  account?: ChatGptAccount
  allowPlan?: boolean
  rememberClient: (clientId: string) => void
  completeRegistration?: () => Promise<void>
}

export async function connectChatGptAccount(
  options: Omit<AuthorizationOptions, 'hostId' | 'account'> & {
    savedClientRequired: boolean
    inspect: () => ReturnType<typeof inspectChatGptRecord>
    save: (record: ChatGptRecord) => void
    locked: <T>(work: () => Promise<T>) => Promise<T>
  },
) {
  const { clientId, signal, inspect, save, locked } = options
  const { hostId, account, unreadable } = await locked(async () => {
    signal.throwIfAborted()
    const { record, unreadable } = inspect()
    if (record) {
      const account = record.accounts.find(
        (entry) => entry.clientId === clientId,
      )
      if (options.savedClientRequired && !account)
        throw new ChatGptPlanError('sign_in_failed')
      return { hostId: record.hostId, account, unreadable }
    }
    if (clientId !== undefined) throw new ChatGptPlanError('sign_in_failed')
    const hostId = `urn:uuid:${randomUUID()}`
    if (!unreadable) save({ version: 1, hostId, accounts: [] })
    return { hostId, account: undefined, unreadable }
  })
  const completeRegistration = unreadable
    ? () =>
        locked(async () => {
          signal.throwIfAborted()
          const { record } = inspect()
          if (record && record.hostId !== hostId)
            throw new ChatGptPlanError('sign_in_failed')
          if (!record) save({ version: 1, hostId, accounts: [] })
        })
    : undefined
  const connected = await authorizeChatGptAccount({
    ...options,
    hostId,
    account,
    completeRegistration,
  })
  return locked(async () => {
    signal.throwIfAborted()
    const { record } = inspect()
    if (!record || record.hostId !== hostId)
      throw new ChatGptPlanError('sign_in_failed')
    const index = record.accounts.findIndex(
      (entry) => entry.clientId === connected.clientId,
    )
    if (
      account
        ? record.accounts[index]?.subject !== account.subject
        : index !== -1
    ) {
      throw new ChatGptPlanError('sign_in_failed')
    }
    if (index === -1) record.accounts.push(connected)
    else record.accounts[index] = connected
    record.activeClientId = connected.clientId
    save(record)
    return {
      clientId: connected.clientId,
      planAllowed: chatGptPlanAllowed(connected.session),
    }
  })
}

async function authorizeChatGptAccount(
  options: AuthorizationOptions,
): Promise<
  ChatGptAccount & { session: NonNullable<ChatGptAccount['session']> }
> {
  const { signal, request, now, account } = options
  signal.throwIfAborted()
  const callback = await openOAuthCallback(signal, CHAT_GPT_CALLBACK)
  try {
    const authorization = await createChatGptAuthorization(callback, {
      hostId: options.hostId,
      clientId: options.clientId,
      idToken: account?.session?.idToken,
      email: account?.email,
      allowPlan: options.allowPlan,
    })
    signal.throwIfAborted()
    options.openBrowser(authorization.url)
    const params = await callback.result
    signal.throwIfAborted()
    const clientId = chatGptCallbackClient(params, options.clientId)
    const code = params.get('code')
    if (!code) throw new ChatGptPlanError('sign_in_failed')
    if (options.completeRegistration) {
      await options.completeRegistration()
      signal.throwIfAborted()
    }
    let tokens: Awaited<ReturnType<typeof exchangeChatGptCode>>
    try {
      tokens = await exchangeChatGptCode(
        request,
        clientId,
        code,
        authorization.verifier,
        callback.url,
      )
    } catch (error) {
      // The registration exists even though this code could not be used.
      if (!signal.aborted && !account) options.rememberClient(clientId)
      throw error
    }
    signal.throwIfAborted()
    const obtainedAt = now()
    const identity = await verifyChatGptIdToken(request, tokens.id_token, {
      clientId,
      nonce: authorization.nonce,
      now: obtainedAt,
      signal,
    })
    if (account && account.subject !== identity.subject)
      throw new ChatGptPlanError('sign_in_failed')
    return {
      clientId,
      subject: identity.subject,
      email: identity.email ?? account?.email,
      session: {
        id: randomUUID(),
        idToken: tokens.id_token,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        obtainedAt,
        expiresAt: obtainedAt + tokens.expires_in * 1000,
        scopes: chatGptScopes(tokens.scope ?? ''),
      },
    }
  } finally {
    callback.close()
  }
}
