import { z } from 'zod'

import { nodeBuffer, randomBytes } from '../../../platform/node/api'
import { runtimeGlobal, runtimeTimers } from '../../../platform/runtime'

import { ChatGptPlanError } from './chatGptErrors'

export type ChatGptHttpResponse = { status: number; text: string }
export type ChatGptHttp = (request: {
  url: string
  method: 'GET' | 'POST'
  form?: Record<string, string>
}) => Promise<ChatGptHttpResponse>

export const CHAT_GPT_ISSUER = 'https://auth.openai.com'
export const CHAT_GPT_JWKS = `${CHAT_GPT_ISSUER}/.well-known/jwks.json`
export const CHAT_GPT_PLAN_SCOPE = 'chatgpt.tokens.use.direct'
export const CHAT_GPT_CALLBACK = { path: '/auth/callback', timeoutMs: 600_000 }
const AUTHORIZE = `${CHAT_GPT_ISSUER}/api/accounts/authorize`
const TOKEN = `${CHAT_GPT_ISSUER}/api/accounts/oauth/token`
const DISCOVERY = `${CHAT_GPT_ISSUER}/.well-known/openid-configuration`
const RESOURCE = 'https://api.openai.com/v1'
const DYNAMIC_CLIENT = 'dynamic_agent_client'
const SCOPES = `openid profile email offline_access resource.invoke ${CHAT_GPT_PLAN_SCOPE}`

export async function createChatGptAuthorization(
  callback: { url: string; state: string },
  options: {
    hostId: string
    clientId?: string
    idToken?: string
    email?: string
    allowPlan?: boolean
  },
) {
  try {
    const verifier = randomBytes(32).toString('base64url')
    const nonce = randomBytes(32).toString('base64url')
    const digest = await runtimeGlobal().crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(verifier),
    )
    const params = new URLSearchParams({
      client_id: options.clientId ?? DYNAMIC_CLIENT,
      ext_agent_host_id: options.hostId,
      response_type: 'code',
      redirect_uri: callback.url,
      scope: SCOPES,
      resource: RESOURCE,
      state: callback.state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: nodeBuffer()
        .from(new Uint8Array(digest))
        .toString('base64url'),
    })
    if (!options.clientId) params.set('agent_name_hint', 'Verbex')
    if (options.idToken) params.set('id_token_hint', options.idToken)
    if (options.email) params.set('login_hint', options.email)
    if (options.allowPlan) params.set('prompt', 'consent')
    return { url: `${AUTHORIZE}?${params.toString()}`, verifier, nonce }
  } catch {
    throw new ChatGptPlanError('sign_in_failed')
  }
}

export function chatGptCallbackClient(
  params: URLSearchParams,
  expected?: string,
) {
  const ids = params.getAll('client_id')
  const clientId = ids.length === 0 ? expected : ids[0]
  if (
    !clientId?.trim() ||
    clientId === DYNAMIC_CLIENT ||
    ids.length > 1 ||
    (expected !== undefined && clientId !== expected)
  ) {
    throw new ChatGptPlanError('sign_in_failed')
  }
  return clientId
}

const tokenFields = z.object({
  access_token: z.string().min(1),
  expires_in: z
    .number()
    .positive()
    .refine((seconds) => Number.isFinite(seconds * 1000)),
  scope: z.string().optional(),
})
const exchangeSchema = tokenFields.extend({
  id_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
})
const refreshSchema = tokenFields.extend({ refresh_token: z.string().min(1) })
const oauthError = z.object({
  error: z.union([z.string(), z.object({ code: z.string() })]),
})
const ended = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
])

export function chatGptJson(response: ChatGptHttpResponse): unknown {
  try {
    return JSON.parse(response.text) as unknown
  } catch {
    return undefined
  }
}

export function chatGptScopes(scope: string) {
  return scope.split(/\s+/).filter(Boolean)
}

async function tokenResponse(
  request: ChatGptHttp,
  form: Record<string, string>,
) {
  const refresh = form.grant_type === 'refresh_token'
  const failure = refresh ? 'temporarily_unavailable' : 'sign_in_failed'
  let response: ChatGptHttpResponse
  try {
    response = await request({
      url: TOKEN,
      method: 'POST',
      form: { ...form, resource: RESOURCE },
    })
  } catch {
    throw new ChatGptPlanError(failure)
  }
  const body = chatGptJson(response)
  if (response.status === 200) return body
  const status = response.status
  if (status >= 400 && status < 500) {
    const parsed = oauthError.safeParse(body)
    if (parsed.success) {
      const value = parsed.data.error
      const code = typeof value === 'string' ? value : value.code
      if (code === 'invalid_client') {
        throw new ChatGptPlanError(refresh ? 'request_failed' : failure, {
          code,
          status,
        })
      }
      if (ended.has(code)) {
        throw new ChatGptPlanError(refresh ? 'not_connected' : failure, {
          code,
          status,
        })
      }
    }
  }
  throw new ChatGptPlanError(failure, { status })
}

export async function exchangeChatGptCode(
  request: ChatGptHttp,
  clientId: string,
  code: string,
  verifier: string,
  redirectUri: string,
) {
  const body = await tokenResponse(request, {
    grant_type: 'authorization_code',
    client_id: clientId,
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
  })
  const parsed = exchangeSchema.safeParse(body)
  if (!parsed.success) throw new ChatGptPlanError('sign_in_failed')
  return parsed.data
}

export async function refreshChatGptToken(
  request: ChatGptHttp,
  clientId: string,
  refreshToken: string,
) {
  const body = await tokenResponse(request, {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: refreshToken,
  })
  const parsed = refreshSchema.safeParse(body)
  if (!parsed.success) throw new ChatGptPlanError('temporarily_unavailable')
  return parsed.data
}

const discoverySchema = z.object({ revocation_endpoint: z.url() })

async function retryRevocationRequest(
  work: () => Promise<ChatGptHttpResponse>,
) {
  for (const delay of [0, 100, 200]) {
    if (delay)
      await new Promise<void>((resolve) =>
        runtimeTimers.setTimeout(resolve, delay),
      )
    try {
      const response = await work()
      if (response.status < 500) return response
    } catch {
      // A transport failure can be retried while the refresh token is available.
    }
  }
  return undefined
}

export async function revokeChatGptToken(
  request: ChatGptHttp,
  clientId: string,
  refreshToken: string,
): Promise<boolean> {
  try {
    const discovery = await retryRevocationRequest(() =>
      request({ url: DISCOVERY, method: 'GET' }),
    )
    if (discovery?.status !== 200) return false
    const parsed = discoverySchema.safeParse(chatGptJson(discovery))
    if (!parsed.success) return false
    const url = new URL(parsed.data.revocation_endpoint)
    if (
      url.protocol !== 'https:' ||
      url.origin !== CHAT_GPT_ISSUER ||
      url.username ||
      url.password
    )
      return false
    const response = await retryRevocationRequest(() =>
      request({
        url: url.href,
        method: 'POST',
        form: {
          token: refreshToken,
          token_type_hint: 'refresh_token',
          client_id: clientId,
        },
      }),
    )
    return response?.status === 200
  } catch {
    return false
  }
}
