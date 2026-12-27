// Builds the worker of the script sandbox and hands it to main.js as text, so
// that the plugin needs no further file next to main.js.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import esbuild from 'esbuild'

const WASM =
  'node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm'
const WASM_SHA256 =
  '105c3bed22d457e43e3d1c3c1c6959fda62a8fe06f0fc8a985303c3a2be72232'

/** Entry points of their own; nothing in main.js imports them as modules. */
export const SCRIPT_SANDBOX_ENTRIES = {
  prelude: 'src/core/script/prelude.ts',
  worker: 'src/core/script/worker.ts',
}

const NAMESPACE = 'script-sandbox'

export function scriptSandboxPlugin(root = process.cwd()) {
  async function bundled(entry, plugins) {
    const { outputFiles, metafile } = await esbuild.build({
      absWorkingDir: root,
      entryPoints: [entry],
      bundle: true,
      write: false,
      metafile: true,
      format: 'iife',
      platform: 'browser',
      target: 'es2020',
      // The names of functions show in error messages of a script.
      minifyWhitespace: true,
      minifySyntax: true,
      // The loader makes an address of its file from this and never opens it,
      // because the worker hands over the bytes.
      define: { 'import.meta.url': '"https://script-sandbox.invalid/"' },
      logLevel: 'error',
      plugins,
    })
    return {
      contents: outputFiles[0].text,
      loader: 'text',
      watchFiles: Object.keys(metafile.inputs)
        .filter((file) => !file.startsWith(`${NAMESPACE}:`))
        .map((file) => path.resolve(root, file)),
    }
  }
  function wasm() {
    const file = path.resolve(root, WASM)
    const bytes = fs.readFileSync(file)
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
    if (sha256 !== WASM_SHA256)
      throw new Error(`Review the script engine: ${WASM} has SHA-256 ${sha256}`)
    return {
      contents: bytes.toString('base64'),
      loader: 'text',
      watchFiles: [file],
    }
  }
  const plugin = {
    name: 'script-sandbox-plugin',
    setup(build) {
      build.onResolve({ filter: /^script-sandbox:/ }, ({ path: name }) => ({
        path: name.slice(NAMESPACE.length + 1),
        namespace: NAMESPACE,
      }))
      build.onLoad({ filter: /.*/, namespace: NAMESPACE }, ({ path: name }) => {
        if (name === 'wasm') return wasm()
        if (name === 'prelude')
          return bundled(SCRIPT_SANDBOX_ENTRIES.prelude, [])
        if (name === 'worker')
          return bundled(SCRIPT_SANDBOX_ENTRIES.worker, [plugin])
        throw new Error(`Unknown part of the script sandbox: ${name}`)
      })
    },
  }
  return plugin
}
