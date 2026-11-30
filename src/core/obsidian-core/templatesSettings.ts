import type { App } from 'obsidian'

import {
  corePluginInstanceEvenIfDisabled,
  enabledCorePlugin,
} from '../obsidian-core/internalPlugins'

export type TemplatesOptions = {
  folder?: string
  dateFormat?: string
  timeFormat?: string
}

export function cleanTemplatesFolder(folder?: string): string {
  return (folder ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
}

export function configuredTemplatesFolder(app: App): string {
  const plugin = (enabledCorePlugin(app, 'templates') ??
    corePluginInstanceEvenIfDisabled(app, 'templates')) as
    | { options?: TemplatesOptions }
    | undefined
  return cleanTemplatesFolder(plugin?.options?.folder)
}
