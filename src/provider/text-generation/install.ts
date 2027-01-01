import { TEXT_GENERATION_V1 } from '../../../contracts/text-generation-v1'

import {
  type TextGenerationProviderDeps,
  createTextGenerationProvider,
} from './provider'

const installedDisposers = new WeakMap<object, () => void>()

/**
 * Publishes the text-generation-v1 provider as a frozen own data property:
 * no getter, writable: false, configurable: true so only unload deletes it.
 */
export function installTextGenerationProvider(
  plugin: object,
  deps: TextGenerationProviderDeps,
): void {
  removeTextGenerationProvider(plugin)
  const { provider, dispose } = createTextGenerationProvider(deps)
  Object.defineProperty(plugin, TEXT_GENERATION_V1, {
    value: Object.freeze(provider),
    enumerable: false,
    writable: false,
    configurable: true,
  })
  installedDisposers.set(plugin, dispose)
}

/** Removes the entry point first, then cancels any in-flight request. */
export function removeTextGenerationProvider(plugin: object): void {
  Reflect.deleteProperty(plugin, TEXT_GENERATION_V1)
  const dispose = installedDisposers.get(plugin)
  if (dispose) {
    installedDisposers.delete(plugin)
    dispose()
  }
}
