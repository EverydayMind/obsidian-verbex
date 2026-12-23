import type { NativeProviderStatus } from '../../provider/interop/NativeProviderHost'

/** The HWPX export can run now: installed, approved and still the same plugin. */
export function exporterReady(
  statuses: readonly NativeProviderStatus[],
): boolean {
  return statuses.some(
    (status) =>
      status.providerId === 'md-to-hwpx' &&
      status.state === 'active' &&
      status.currentProviderCause !== 'instance_changed' &&
      status.descriptor?.tools.some((tool) => tool.name === 'export_note'),
  )
}
