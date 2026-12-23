import { useEffect, useState } from 'react'

import type { NativeProviderHost } from '../../provider/interop/NativeProviderHost'

import { exporterReady } from './exporterReady'

export function useExporterConnected(host: NativeProviderHost): boolean {
  const [connected, setConnected] = useState(false)
  useEffect(() => {
    const update = () => setConnected(exporterReady(host.getStatuses()))
    update()
    return host.onStatusesChanged(update)
  }, [host])
  return connected
}
