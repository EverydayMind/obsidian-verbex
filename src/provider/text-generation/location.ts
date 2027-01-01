import type { TextGenerationDescription } from '../../../contracts/text-generation-v1'
import type { LLMProviderType } from '../../types/provider.types'

const PRIVATE_DNS_SUFFIX_RE =
  /\.(?:local|localdomain|lan|home|internal|intranet|corp|arpa)$/
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const IPV6_MAPPED_HEX_RE = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/
const IPV6_MAPPED_DOTTED_RE =
  /^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

export type TextGenerationLocation = TextGenerationDescription['location']

function classifyIpv4(
  a: number,
  b: number,
  c: number,
  d: number,
): TextGenerationLocation {
  if (a > 255 || b > 255 || c > 255 || d > 255) return 'unknown'
  if (a === 127) return 'local'
  if (
    a === 0 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  ) {
    return 'unknown'
  }
  return 'external'
}

export function classifyAddressLocation(
  providerType: LLMProviderType,
  rawAddress: string,
): TextGenerationLocation {
  if (providerType === 'chatgpt') return 'external'
  let url: URL
  try {
    url = new URL(rawAddress)
  } catch {
    return 'unknown'
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'unknown'
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host) return 'unknown'

  if (host.startsWith('[') && host.endsWith(']')) {
    const v6 = host.slice(1, -1)
    if (v6 === '::1') return 'local'
    if (v6 === '::') return 'unknown'
    const mappedHex = IPV6_MAPPED_HEX_RE.exec(v6)
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16)
      const lo = Number.parseInt(mappedHex[2], 16)
      return classifyIpv4(hi >> 8, hi & 0xff, lo >> 8, lo & 0xff)
    }
    const mappedDot = IPV6_MAPPED_DOTTED_RE.exec(v6)
    if (mappedDot) {
      return classifyIpv4(
        Number(mappedDot[1]),
        Number(mappedDot[2]),
        Number(mappedDot[3]),
        Number(mappedDot[4]),
      )
    }
    const first = Number.parseInt(v6.split(':')[0] || '0', 16)
    if ((first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80) {
      return 'unknown'
    }
    return 'external'
  }

  const ipv4 = IPV4_RE.exec(host)
  if (ipv4) {
    return classifyIpv4(
      Number(ipv4[1]),
      Number(ipv4[2]),
      Number(ipv4[3]),
      Number(ipv4[4]),
    )
  }
  if (host === 'localhost' || host.endsWith('.localhost')) return 'local'
  if (!host.includes('.') || PRIVATE_DNS_SUFFIX_RE.test(host)) return 'unknown'
  return 'external'
}

/** Without trailing slashes and userinfo. A query can choose the service. */
export function normalizeAddress(rawAddress: string): string {
  const trimmed = rawAddress.trim()
  try {
    const url = new URL(trimmed)
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}${url.search}`
  } catch {
    return trimmed.replace(/\/+$/, '')
  }
}
