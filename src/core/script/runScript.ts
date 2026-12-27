import { runtimeTimers } from '../../platform/runtime'

import {
  type ScriptError,
  type ScriptJob,
  type ScriptReply,
  type ScriptRequest,
  emptyReply,
} from './protocol'
import { readReply } from './replySchema'

/** The worker as text and the engine in base64, built into the plugin. */
export type ScriptSandbox = { worker: string; wasm: string }
export type ScriptWorker = Pick<Worker, 'postMessage' | 'terminate'> & {
  onmessage: ((event: MessageEvent<unknown>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
}

/** Loading the engine and answering, on top of the time of the script. */
const GRACE_MS = 1500

let sandbox: ScriptSandbox | undefined
let bytes: ArrayBuffer | undefined

export function configureScriptSandbox(next: ScriptSandbox | undefined): void {
  sandbox = next
  bytes = undefined
}
export const scriptSandboxReady = (): boolean => sandbox !== undefined

function engineBytes({ wasm }: ScriptSandbox): ArrayBuffer {
  bytes ??= Uint8Array.from(atob(wasm), (char) => char.charCodeAt(0)).buffer
  return bytes
}

function openWorker(source: string): ScriptWorker {
  const url = URL.createObjectURL(
    new Blob([source], { type: 'text/javascript' }),
  )
  try {
    return new Worker(url)
  } finally {
    // The worker has the address by now; the next one gets its own.
    runtimeTimers.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
}

const failed = (
  kind: ScriptError['kind'],
  message: string = kind,
): ScriptReply => ({
  ...emptyReply(),
  error: { kind, name: 'Error', message },
})

/**
 * Runs one script in a worker of its own, which ends with the answer, the time
 * limit or the cancellation, whichever comes first.
 */
export async function runScript(
  request: ScriptRequest,
  signal?: AbortSignal,
  open: (source: string) => ScriptWorker = openWorker,
): Promise<ScriptReply> {
  const parts = sandbox
  if (!parts) return failed('engine', 'no sandbox')
  signal?.throwIfAborted()
  const worker = open(parts.worker)
  const ended: (() => void)[] = [() => worker.terminate()]
  try {
    return await new Promise<ScriptReply>((resolve, reject) => {
      const timer = runtimeTimers.setTimeout(
        () => resolve(failed('time')),
        request.milliseconds + GRACE_MS,
      )
      const cancel = () => reject(new Error('aborted'))
      signal?.addEventListener('abort', cancel, { once: true })
      ended.push(
        () => runtimeTimers.clearTimeout(timer),
        () => signal?.removeEventListener('abort', cancel),
      )
      worker.onmessage = ({ data }) =>
        resolve(readReply(data) ?? failed('engine', 'unreadable answer'))
      worker.onerror = ({ message }) => resolve(failed('engine', message))
      const job: ScriptJob = { request, wasm: engineBytes(parts) }
      worker.postMessage(job)
    })
  } finally {
    for (const end of ended) end()
  }
}
