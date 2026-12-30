import type {
  PluginTable,
  PluginTableReader,
} from '../../core/tables/pluginTable'
import { L } from '../../i18n/modelText'
import { runtimeTimers } from '../../platform/runtime'
import {
  aiPrivateRefusalTextFor,
  isAiPrivatePath,
} from '../../security/aiPrivatePaths'
import { AiPrivateReadError } from '../../security/aiPrivateRefusal'
import { KORDOC_PROVIDER_ID } from '../contract'

import { readDocumentTable } from './documentTable'
import { hostReadCause } from './hostReadFailure'
import { HostInternalReadError, hostReadResult } from './hostReadResult'
import type { NativeProviderHost } from './NativeProviderHost'
import type { PluginCall } from './pluginTableCall'
import { type TablePlugin, tablePluginProblem } from './pluginTableState'
import { ProviderCallInterrupted } from './providerCall'
import { providerCallCancelled } from './providerCallError'
import { readSheetTable } from './sheetTable'

const EXCEL: TablePlugin = {
  id: 'excel-hands',
  name: 'Excel Hands',
  tool: 'read_range',
}
const KORDOC: TablePlugin = {
  id: KORDOC_PROVIDER_ID,
  name: 'KorDoc Transform',
  tool: 'read_tables',
}
const PAUSE_MS = 300
/** Passing states: another call of the plugin, a save, a rescan. */
const RETRY = new Set(['busy', 'vault_changed', 'stale'])

type FileState = { mtime: number; size: number }

function fileState(
  native: NativeProviderHost,
  path: string,
): FileState | undefined {
  const file = native.hostContext().app.vault.getAbstractFileByPath(path) as {
    stat?: FileState
  } | null
  return file?.stat && { mtime: file.stat.mtime, size: file.stat.size }
}

const failed = (reason: string, providerId?: string): PluginTable => ({
  kind: 'problem',
  reason,
  ...(providerId ? { providerId } : {}),
})

const timedOut = (name: string) =>
  L({
    ko: `${name}에서 시간 안에 읽지 못했다. 잠시 뒤 다시 실행하거나 범위를 줄인다.`,
    en: `${name} did not finish in time. Run again later, or read a smaller range.`,
  })

/** Reads one table of a workbook or a document through its format's plugin. */
export function pluginTableReader(
  native: NativeProviderHost | undefined,
): PluginTableReader {
  return async (path, pick, { signal, until }) => {
    const cancelled = () => {
      if (signal?.aborted)
        throw new ProviderCallInterrupted(providerCallCancelled())
    }
    cancelled()
    const extension = path.split('.').pop()?.toLowerCase()
    const plugin = extension === 'xlsx' ? EXCEL : KORDOC
    if (!native)
      return failed(
        L({
          ko: '여기서는 플러그인을 부를 수 없어 이 형식의 표를 읽지 못한다.',
          en: 'Plugins cannot be called here, so tables of this format cannot be read.',
        }),
      )

    // One clock for the whole read, however many calls it takes.
    const clock = new AbortController()
    const stop = () => clock.abort()
    signal?.addEventListener('abort', stop, { once: true })
    const timer = runtimeTimers.setTimeout(
      stop,
      Math.max(0, until - Date.now()),
    )
    const over = () => clock.signal.aborted || Date.now() >= until
    const pause = () =>
      new Promise<void>((resolve) => {
        runtimeTimers.setTimeout(
          resolve,
          Math.max(0, Math.min(PAUSE_MS, until - Date.now())),
        )
      })
    let called = false
    const call: PluginCall = async (args) => {
      for (;;) {
        called = true
        try {
          return await hostReadResult(
            native.hostContext(),
            plugin.id,
            plugin.tool,
            args,
            clock.signal,
            undefined,
            (changed, oldPath) => changed === path || oldPath === path,
          )
        } catch (error) {
          if (hostReadCause(error) !== 'busy' || over()) throw error
          await pause()
        }
      }
    }
    try {
      for (;;) {
        cancelled()
        if (over()) return failed(timedOut(plugin.name))
        if (isAiPrivatePath(path)) return failed(aiPrivateRefusalTextFor(path))
        await native.refresh(clock.signal)
        const unusable = tablePluginProblem(native, plugin)
        if (unusable) return unusable
        const before = fileState(native, path)
        if (!before)
          return failed(
            L({ ko: '파일이 없다.', en: 'The file does not exist.' }),
          )
        try {
          const read = plugin === EXCEL ? readSheetTable : readDocumentTable
          const answer = await read(call, path, pick, until)
          cancelled()
          if (isAiPrivatePath(path))
            return failed(aiPrivateRefusalTextFor(path))
          const after = fileState(native, path)
          if (after?.mtime !== before.mtime || after.size !== before.size) {
            await pause()
            if (!over()) continue
            return failed(
              L({
                ko: '읽는 동안 파일이 바뀌었다. 저장이 끝난 뒤 다시 실행한다.',
                en: 'The file changed while it was read. Run again after it is saved.',
              }),
            )
          }
          return { ...answer, providerId: plugin.id }
        } catch (error) {
          cancelled()
          if (over()) return failed(timedOut(plugin.name), plugin.id)
          if (!RETRY.has(hostReadCause(error))) throw error
          await pause()
          if (over())
            return failed(
              L({
                ko: `${plugin.name} 플러그인이 바쁘거나 파일이 계속 바뀌어 읽지 못했다. 잠시 뒤 다시 실행한다.`,
                en: `${plugin.name} stayed busy or the file kept changing. Run again later.`,
              }),
              plugin.id,
            )
        }
      }
    } catch (error) {
      cancelled()
      if (error instanceof AiPrivateReadError) return failed(error.message)
      if (over()) return failed(timedOut(plugin.name), plugin.id)
      const text =
        error instanceof HostInternalReadError && error.content
          ? error.content.slice(0, 600)
          : error instanceof Error
            ? error.message.slice(0, 200)
            : ''
      return failed(
        L({
          ko: `${plugin.name} 플러그인이 읽지 못했다: ${text}`,
          en: `${plugin.name} could not read it: ${text}`,
        }),
        called ? plugin.id : undefined,
      )
    } finally {
      runtimeTimers.clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
    }
  }
}
