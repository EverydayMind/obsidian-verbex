import { type App, Notice, type Plugin } from 'obsidian'

import type { NativeProviderHost } from '../../provider/interop/NativeProviderHost'
import type { SessionApprovalRequest } from '../../provider/interop/sessionCall'
import type { VerbexSettings } from '../../settings/schema/setting.types'

import { RewriteJobs } from './rewriteJobs'
import { RewriteModal, ui } from './RewriteModal'
import { rewrites } from './rewriteTools'
import { workingCopyAdapter } from './workingCopyAdapter'

export function installRewrite(
  plugin: Pick<Plugin, 'app' | 'register'> & {
    settings: VerbexSettings
    nativeProviderHost: NativeProviderHost
  },
  approve: (
    app: App,
    request: SessionApprovalRequest,
    signal?: AbortSignal,
    batch?: string,
  ) => Promise<'allow' | 'reject'>,
) {
  const { app, nativeProviderHost: host } = plugin
  let signal: AbortSignal, batch: string, notice: Notice | undefined
  function progress(state: string, count?: string) {
    const message = [ui(state), count].filter(Boolean).join(' · ')
    if (count || state === 'preparing') {
      if (notice) notice.setMessage(message)
      else notice = new Notice(message, 0)
    } else {
      notice?.hide()
      notice = undefined
      new Notice(message)
    }
  }
  function ask(
    data: ConstructorParameters<typeof RewriteModal>[1],
    blocked: number[] = [],
  ) {
    signal.throwIfAborted()
    return new Promise<string[] | null>((resolve) =>
      new RewriteModal(app, data, blocked, resolve, signal).open(),
    )
  }
  const jobs = new RewriteJobs(app.vault.adapter, {
    get settings() {
      return plugin.settings
    },
    copy: workingCopyAdapter(host),
    progress,
    opened: async (_, s) => {
      signal = s
    },
    slice: (k, n) => progress('slices', [k, n].join('/')),
    batch: (k, n) => {
      batch = [k, n].join('/')
      progress('batch', batch)
    },
    confirmPrep: async (f) => (await ask(f)) !== null,
    review: async (job, blocked) => {
      progress(
        'review',
        job.rows.filter((r) => r.status === 'proposed').length.toString(),
      )
      const result = await ask(job, blocked)
      if (!result && !blocked.length) throw new Error('review_closed')
      return result ?? []
    },
    approvePlan: (request, s) => approve(app, request, s ?? signal, batch),
  })
  rewrites.set(host, jobs)
  plugin.register(() => {
    jobs.dispose()
    notice?.hide()
    rewrites.delete(host)
  })
}
