/** The language itself, and the little of a worker that the engine and worker.ts use. */
const KEPT = new Set(
  [
    'Object Function Array Number Boolean String Symbol BigInt Date Math JSON Intl RegExp Promise Proxy Reflect Iterator',
    'Error AggregateError EvalError RangeError ReferenceError SyntaxError TypeError URIError',
    'Map Set WeakMap WeakSet WeakRef FinalizationRegistry ArrayBuffer SharedArrayBuffer DataView Atomics',
    'Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array',
    'Float16Array Float32Array Float64Array BigInt64Array BigUint64Array',
    'Infinity NaN undefined globalThis parseInt parseFloat isNaN isFinite',
    'encodeURI encodeURIComponent decodeURI decodeURIComponent',
    'self onmessage postMessage console performance setTimeout clearTimeout URL TextDecoder WebAssembly WorkerGlobalScope',
  ]
    .join(' ')
    .split(' '),
)

/**
 * Takes everything else out of reach of a worker. Electron gives workers Node's
 * process and require, and every worker can reach the network, stores, devices
 * and further workers. A list of what may stay also covers what a later version
 * of the platform adds.
 */
export function sealScope(scope: object): void {
  let owner = scope as object | null
  while (owner && owner !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(owner))
      if (!KEPT.has(name))
        try {
          Object.defineProperty(scope, name, { value: undefined })
        } catch {
          // What cannot be replaced here is not reachable from the sandbox either.
        }
    owner = Object.getPrototypeOf(owner) as object | null
  }
}
