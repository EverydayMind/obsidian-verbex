import fs from 'node:fs/promises'

// The Emscripten loader of PGlite 0.2.17 is inlined in dist/index.js (the import entry the main
// build uses) and also shipped as dist/postgres.js. The two copies are minified differently, so the
// worker flag has two spellings; the dynamic EM_ASM/EM_JS compilation strings are the same.
const workerFlag =
  /ENVIRONMENT_IS_WORKER=typeof WorkerGlobalScope(?:!="undefined"|<"u")/g
const replacements = [
  [
    'ASM_CONSTS[start]=eval(func)',
    "throw new Error('Dynamic side-module EM_ASM is unsupported in Verbex')",
  ],
  [
    'moduleExports[name]=eval(func)',
    "throw new Error('Dynamic side-module EM_JS is unsupported in Verbex')",
  ],
]
const loaderMarker = replacements[0][0]

export function patchMainThreadPostgres(source) {
  if ((source.match(workerFlag) ?? []).length !== 1) {
    throw new Error(`PGlite 0.2.17 shim target changed: ${workerFlag.source}`)
  }
  source = source.replace(workerFlag, 'ENVIRONMENT_IS_WORKER = false')
  for (const [before, after] of replacements) {
    if (source.split(before).length !== 2) {
      throw new Error(`PGlite 0.2.17 shim target changed: ${before}`)
    }
    source = source.replace(before, after)
  }
  return source
}

export function pgliteShimPlugin({ mainThread = false } = {}) {
  return {
    name: 'pglite-shim-plugin',
    setup(build) {
      let patched = 0
      build.onStart(() => {
        patched = 0
      })
      build.onLoad({ filter: /@electric-sql[/\\]pglite/ }, async (args) => {
        let source = await fs.readFile(args.path, 'utf8')
        // Patch whichever module carries the Emscripten loader, not a fixed file name: 0.2.12
        // imported dist/postgres.js, 0.2.17 inlines the loader in dist/index.js.
        if (mainThread && source.includes(loaderMarker)) {
          source = patchMainThreadPostgres(source)
          patched += 1
        }
        // Obsidian's renderer has Node globals but uses browser resource loading.
        return { contents: `const process = {};\n${source}`, loader: 'js' }
      })
      build.onEnd((result) => {
        if (mainThread && result.errors.length === 0 && patched === 0) {
          return {
            errors: [
              {
                text: 'pglite-shim-plugin: no PGlite module with the Emscripten loader was bundled, so eval() would stay in main.js',
              },
            ],
          }
        }
        return null
      })
    },
  }
}
