// These subpaths are published through package exports, which TypeScript's
// legacy `moduleResolution: node` does not inspect.
declare module '@jitl/quickjs-wasmfile-release-sync/ffi' {
  export { QuickJSFFI } from '@jitl/quickjs-wasmfile-release-sync/dist/ffi'
}
declare module '@jitl/quickjs-wasmfile-release-sync/emscripten-module' {
  import type {
    EmscriptenModuleLoader,
    QuickJSEmscriptenModule,
  } from '@jitl/quickjs-ffi-types'

  const loader: EmscriptenModuleLoader<QuickJSEmscriptenModule>
  export default loader
}
