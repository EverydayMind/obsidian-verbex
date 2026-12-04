import { requireApiVersion } from 'obsidian'
import type { CliFlags, Plugin } from 'obsidian'

import type { LexicalIndexRepository } from '../context/LexicalIndex'
import type { VerbexSettings } from '../settings/schema/setting.types'

import { executeCliSearch } from './verbexCliSearch'

const searchFlags: CliFlags = {
  query: { value: '<text>', description: 'Search terms', required: true },
  limit: { value: '<n>', description: 'Maximum results (1–50, default 10)' },
  folder: { value: '<path>', description: 'Search within a vault folder' },
  format: { value: '<text|json>', description: 'Output format (default text)' },
}

// Plugin.registerCliHandler arrived in Obsidian 1.12.2, above minAppVersion.
// The community review's no-unsupported-api rule accepts a literal
// requireApiVersion check around the call, not a typeof check.
export function isCliApiAvailable(): boolean {
  return requireApiVersion('1.12.2')
}

export class VerbexCli {
  private registered = false

  constructor(
    private readonly plugin: Pick<Plugin, 'app' | 'registerCliHandler'>,
    private readonly getSettings: () => VerbexSettings,
    private readonly isActive: () => boolean,
    private readonly getIndex: () => LexicalIndexRepository | undefined,
  ) {}

  registerIfEnabled(): void {
    if (this.registered || !this.enabled()) return
    if (requireApiVersion('1.12.2')) {
      try {
        this.plugin.registerCliHandler(
          'verbex:search',
          'Search the vault using the Verbex keyword index.',
          searchFlags,
          (params) =>
            executeCliSearch(
              params,
              this.plugin.app,
              this.getIndex,
              this.getSettings,
              () => this.enabled(),
            ),
        )
        this.registered = true
      } catch (error) {
        console.warn('[Verbex] Could not register verbex:search.', error)
      }
    }
  }

  private enabled(): boolean {
    return this.isActive() && this.getSettings().verbex.cli.searchEnabled
  }
}
