import wasm from 'script-sandbox:wasm'
import worker from 'script-sandbox:worker'

import type { ScriptSandbox } from './runScript'

export const SCRIPT_SANDBOX: ScriptSandbox = { worker, wasm }
