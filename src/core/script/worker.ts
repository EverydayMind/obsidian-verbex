import './workerSeal'

import prelude from 'script-sandbox:prelude'

import { runInEngine } from './engine'
import { type ScriptJob, type ScriptReply, emptyReply } from './protocol'
import { newEngine } from './variant'

/** Runs one script and answers once; the app ends the worker after that. */
const scope = self as unknown as {
  onmessage: (event: { data: ScriptJob }) => void
  postMessage: (reply: ScriptReply) => void
}
scope.onmessage = ({ data: { request, wasm } }) => {
  void newEngine(wasm)
    .then((engine) => runInEngine(request, engine, prelude))
    .catch((error: unknown) => ({
      ...emptyReply(),
      error: { kind: 'engine' as const, name: 'Error', message: String(error) },
    }))
    .then((reply) => scope.postMessage(reply))
}
