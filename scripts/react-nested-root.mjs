import fs from 'node:fs/promises'
import path from 'node:path'

// React DOM keeps the last root that committed with synchronous work left in a
// module variable (rootWithNestedUpdates, `zk` in the minified build) and never
// clears it. After a plugin reload that root's alternate fiber still holds the
// old plugin through props, so the whole previous generation stays alive. This
// build-time patch stores a WeakRef to the root instead. The infinite-update
// detection is unchanged: the same root is still recognised while it is alive,
// and a collected root can no longer be committed again anyway.

const productionReplacements = [
  [
    'a===zk?yk++:(yk=0,zk=a)',
    'null!==zk&&a===zk.deref()?yk++:(yk=0,zk=new WeakRef(a))',
  ],
]

const developmentReplacements = [
  [
    'if (root === rootWithNestedUpdates) {',
    'if (rootWithNestedUpdates !== null && root === rootWithNestedUpdates.deref()) {',
  ],
  [
    'rootWithNestedUpdates = root;',
    'rootWithNestedUpdates = new WeakRef(root);',
  ],
]

function applyReplacements(source, replacements) {
  for (const [before, after] of replacements) {
    if (source.split(before).length !== 2) {
      throw new Error(`react nested-root patch target changed: ${before}`)
    }
    source = source.replace(before, () => after)
  }
  return source
}

export function patchReactDomProduction(source) {
  return applyReplacements(source, productionReplacements)
}

export function patchReactDomDevelopment(source) {
  return applyReplacements(source, developmentReplacements)
}

function normalizePath(p) {
  return p.replace(/\\/g, '/')
}

export function reactNestedRootPlugin() {
  const patchedFiles = new Set()
  const plugin = {
    name: 'react-nested-root-plugin',
    setup(build) {
      build.onStart(() => {
        patchedFiles.clear()
      })
      build.onLoad(
        {
          filter:
            /node_modules[/\\]react-dom[/\\]cjs[/\\]react-dom\.(production\.min|development)\.js$/,
        },
        async (args) => {
          const source = await fs.readFile(args.path, 'utf8')
          const contents = /production\.min\.js$/.test(args.path)
            ? patchReactDomProduction(source)
            : patchReactDomDevelopment(source)
          patchedFiles.add(normalizePath(args.path))
          return { contents, loader: 'js' }
        },
      )
    },
  }
  // esbuild rejects unknown enumerable plugin fields, so this one is hidden.
  Object.defineProperty(plugin, 'patchedFiles', { value: patchedFiles })
  return plugin
}

const reactDomInput =
  /node_modules\/react-dom\/cjs\/react-dom\.(production\.min|development)\.js$/

export function checkReactNestedRootPatch({ metafile, patchedFiles }) {
  const problems = []
  const inputs = Object.keys(metafile?.inputs ?? {}).map(normalizePath)
  const reactDom = inputs.filter((p) => reactDomInput.test(p))
  if (reactDom.length !== 1) {
    problems.push(
      `react-dom production or development build must appear exactly once in the bundle inputs (found ${reactDom.length})`,
    )
  }
  const profiling = inputs.filter((p) =>
    /node_modules\/react-dom\/cjs\/react-dom\.profiling\.min\.js$/.test(p),
  )
  if (profiling.length > 0) {
    problems.push(
      `react-dom profiling build must not be bundled: ${profiling.join(', ')}`,
    )
  }
  const patched = new Set(
    [...(patchedFiles ?? [])].map((p) => path.resolve(normalizePath(p))),
  )
  for (const file of reactDom) {
    // Linked dependencies may produce a metafile path beginning with ../.
    const isPatched = patched.has(path.resolve(file))
    if (!isPatched) {
      problems.push(`react-dom input was not patched: ${file}`)
    }
  }
  return problems
}
