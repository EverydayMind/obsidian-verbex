import loader from '@jitl/quickjs-wasmfile-release-sync/emscripten-module'
import { QuickJSFFI } from '@jitl/quickjs-wasmfile-release-sync/ffi'
import {
  type QuickJSSyncVariant,
  type QuickJSWASMModule,
  newQuickJSWASMModuleFromVariant,
  newVariant,
} from 'quickjs-emscripten-core'

/** A new engine from its bytes; the loader of the package would fetch them. */
export function newEngine(wasmBinary: ArrayBuffer): Promise<QuickJSWASMModule> {
  const variant: QuickJSSyncVariant = {
    type: 'sync',
    importFFI: () => Promise.resolve(QuickJSFFI),
    importModuleLoader: () => Promise.resolve(loader),
  }
  return newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmBinary }))
}
