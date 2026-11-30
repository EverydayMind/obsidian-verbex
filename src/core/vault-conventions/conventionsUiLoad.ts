import type { App } from 'obsidian'

import { sha256Hex } from '../../utils/hash'

import { VAULT_CONVENTIONS_PATH } from './conventionsSchema'

/**
 * The parser reports an oversized file as `too_large` before it looks at the
 * version, so a future-version file over the size limit would look resettable.
 * True when the text is JSON whose `version` is present and not 1.
 */
export function isFutureVersionText(text: string): boolean {
  try {
    const data: unknown = JSON.parse(text)
    return (
      data !== null &&
      typeof data === 'object' &&
      'version' in data &&
      data.version !== 1
    )
  } catch {
    return false
  }
}

export type OversizedConventionsInfo = {
  sha256: string
  futureVersion: boolean
}

/** Reads an oversized file once so the window keeps its SHA-256 as the base. */
export async function inspectOversizedConventions(
  app: App,
): Promise<OversizedConventionsInfo | null> {
  try {
    const text = await app.vault.adapter.read(VAULT_CONVENTIONS_PATH)
    return {
      sha256: await sha256Hex(text),
      futureVersion: isFutureVersionText(text),
    }
  } catch {
    return null
  }
}
