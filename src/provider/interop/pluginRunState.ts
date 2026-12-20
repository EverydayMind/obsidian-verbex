import type { App } from 'obsidian'

import { readDataMember } from './descriptorReader'

export function pluginRunState(app: App, id: string) {
  try {
    return inspectPluginRunState(readDataMember(app, 'plugins'), id)
  } catch {
    return 'unknown' as const
  }
}

export function pluginIsRunningForSkills(app: App, id: string): boolean {
  const state = pluginRunState(app, id)
  return state === 'running' || state === 'unknown'
}

export type PluginRunState =
  | 'running'
  | 'off'
  | 'enabled_not_running'
  | 'not_installed'
  | 'unknown'

/** Interpret a registry without invoking any of its accessors. */
export function inspectPluginRunState(
  registry: unknown,
  id: string,
): PluginRunState {
  try {
    if (!registry || typeof registry !== 'object') return 'unknown'
    const instances = readDataMember(registry, 'plugins')
    const manifests = readDataMember(registry, 'manifests')
    const enabled = readDataMember(registry, 'enabledPlugins')
    if (
      !instances ||
      typeof instances !== 'object' ||
      !manifests ||
      typeof manifests !== 'object' ||
      !(enabled instanceof Set)
    )
      return 'unknown'
    const instance = Object.getOwnPropertyDescriptor(instances, id)
    const manifest = Object.getOwnPropertyDescriptor(manifests, id)
    if (
      (instance && !('value' in instance)) ||
      (manifest && !('value' in manifest))
    )
      return 'unknown'
    if (
      instance &&
      instance.value !== null &&
      typeof instance.value === 'object'
    )
      return 'running'
    if (instance && instance.value != null) return 'unknown'
    const isEnabled = Set.prototype.has.call(enabled, id) as boolean
    if (isEnabled) return 'enabled_not_running'
    return manifest ? 'off' : 'not_installed'
  } catch {
    return 'unknown'
  }
}

/** Read only own data properties from the private manifest registry. */
export function pluginManifestName(
  app: unknown,
  id: string,
): string | undefined {
  try {
    const own = (object: unknown, key: string): unknown => {
      if (!object || typeof object !== 'object') return undefined
      const descriptor = Object.getOwnPropertyDescriptor(object, key)
      return descriptor && 'value' in descriptor ? descriptor.value : undefined
    }
    const registry = own(app, 'plugins')
    const manifests = own(registry, 'manifests')
    const manifest = own(manifests, id)
    const name = own(manifest, 'name')
    return typeof name === 'string' ? name : undefined
  } catch {
    return undefined
  }
}
