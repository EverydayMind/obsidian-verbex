import { z } from 'zod'

import { runtimeGlobal } from '../../../platform/runtime'

import { ChatGptPlanError } from './chatGptErrors'
import { CHAT_GPT_ISSUER, CHAT_GPT_JWKS, chatGptJson } from './chatGptOAuth'
import type { ChatGptHttp } from './chatGptOAuth'

const headerSchema = z.object({
  alg: z.literal('RS256'),
  kid: z.string().min(1),
  crit: z.never().optional(),
})
const claimsSchema = z.object({
  iss: z.literal(CHAT_GPT_ISSUER),
  sub: z.string().min(1),
  aud: z.union([z.string(), z.array(z.string())]),
  azp: z.string().optional(),
  exp: z.number(),
  nonce: z.string(),
  email: z.string().optional(),
})
const jwksSchema = z.object({ keys: z.array(z.unknown()) })
const keySchema = z.object({
  kid: z.string(),
  kty: z.literal('RSA'),
  n: z.string().min(1),
  e: z.string().min(1),
  alg: z.literal('RS256').optional(),
  use: z.literal('sig').optional(),
  key_ops: z.array(z.string()).optional(),
})
const CLOCK_SKEW_SECONDS = 300

function decode(segment: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(segment))
    throw new ChatGptPlanError('sign_in_failed')
  return Uint8Array.from(
    runtimeGlobal().atob(segment.replace(/-/g, '+').replace(/_/g, '/')),
    (character) => character.charCodeAt(0),
  )
}

function jsonSegment(segment: string): unknown {
  return JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(decode(segment)),
  ) as unknown
}

async function findKey(
  request: ChatGptHttp,
  kid: string,
  signal?: AbortSignal,
) {
  for (let attempt = 0; attempt < 2; attempt++) {
    signal?.throwIfAborted()
    const response = await request({ url: CHAT_GPT_JWKS, method: 'GET' })
    if (response.status !== 200) break
    const keys = jwksSchema.parse(chatGptJson(response)).keys
    const matching = keys.filter(
      (key) => z.object({ kid: z.literal(kid) }).safeParse(key).success,
    )
    if (matching.length === 1) return keySchema.parse(matching[0])
    if (matching.length > 1) break
  }
  throw new ChatGptPlanError('sign_in_failed')
}

export async function verifyChatGptIdToken(
  request: ChatGptHttp,
  token: string,
  expected: {
    clientId: string
    nonce: string
    now: number
    signal?: AbortSignal
  },
): Promise<{ subject: string; email?: string }> {
  try {
    const segments = token.split('.')
    if (segments.length !== 3) throw new ChatGptPlanError('sign_in_failed')
    const [header, payload, signature] = segments
    const { kid } = headerSchema.parse(jsonSegment(header))
    const claims = claimsSchema.parse(jsonSegment(payload))
    const audiences = typeof claims.aud === 'string' ? [claims.aud] : claims.aud
    if (
      !audiences.includes(expected.clientId) ||
      (claims.azp !== undefined && claims.azp !== expected.clientId) ||
      claims.exp <= expected.now / 1000 - CLOCK_SKEW_SECONDS ||
      claims.nonce !== expected.nonce
    ) {
      throw new ChatGptPlanError('sign_in_failed')
    }
    const subtle = runtimeGlobal().crypto.subtle
    const jwk = await findKey(request, kid, expected.signal)
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
    const key = await subtle.importKey('jwk', jwk, algorithm, false, ['verify'])
    const valid = await subtle.verify(
      algorithm,
      key,
      decode(signature),
      new TextEncoder().encode(`${header}.${payload}`),
    )
    if (!valid) throw new ChatGptPlanError('sign_in_failed')
    return { subject: claims.sub, email: claims.email }
  } catch {
    throw new ChatGptPlanError('sign_in_failed')
  }
}
