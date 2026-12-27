import { scriptSandboxReady } from './runScript'

export const RUN_SCRIPT = 'run_script'

let enabled: () => boolean = () => false

/** The setting is asked for at every use, so that it works without a restart. */
export function setScriptSwitch(next: () => boolean): void {
  enabled = next
}
export const scriptToolReady = (): boolean => scriptSandboxReady() && enabled()
