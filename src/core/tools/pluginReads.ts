import type { NativeProviderHost } from '../../provider/interop/NativeProviderHost'
import { pluginTableReader } from '../../provider/interop/pluginTables'

import type { ToolExecutionContext } from './localToolCommon'
import { readerProviders } from './sourceReadHint'

/** What approved plugins can read for the built-in tools. */
export const pluginReads = (
  native: NativeProviderHost | undefined,
): Pick<ToolExecutionContext, 'readerProviders' | 'readPluginTable'> => ({
  readerProviders: readerProviders(native?.getStatuses()),
  readPluginTable: pluginTableReader(native),
})
