import { runtimeTimers } from '../../platform/runtime'

import type { HostContext } from './editorActions'
import { EditorCapabilityUnavailable } from './editorCapabilityCall'
import { ProviderCallInterrupted } from './providerCallError'

/** How long an ownership check waits for a provider another query is using. */
const BUSY_WAIT_MS = 1500

const refusedAsBusy = (error: unknown) =>
  (error instanceof EditorCapabilityUnavailable &&
    error.reason === 'provider_busy') ||
  (error instanceof ProviderCallInterrupted && error.reason === 'busy')

/**
 * A busy provider was not asked at all, so asking again is safe. The list of
 * open documents is also read by the screen, right when an approval closes, and
 * that takes milliseconds; a provider that stays busy is still unverifiable.
 */
export async function whenIdle<T>(
  host: HostContext,
  providerId: string,
  ask: () => Promise<T>,
): Promise<T> {
  const until = performance.now() + BUSY_WAIT_MS
  for (;;) {
    try {
      return await ask()
    } catch (error) {
      if (!refusedAsBusy(error) || performance.now() >= until) throw error
    }
    do
      await new Promise<void>((resolve) => {
        runtimeTimers.setTimeout(resolve, 20)
      })
    while (host.busy.has(providerId) && performance.now() < until)
  }
}
