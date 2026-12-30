import type { PluginTable } from '../../core/tables/pluginTable'
import { L } from '../../i18n/modelText'

import type { NativeProviderHost } from './NativeProviderHost'

export type TablePlugin = { id: string; name: string; tool: string }

type Plugins = {
  plugins?: {
    manifests?: Record<string, unknown>
    enabledPlugins?: Set<string>
  }
}

/** Why the plugin's read tool cannot be used now; undefined when it can. */
export function tablePluginProblem(
  native: NativeProviderHost,
  { id, name, tool }: TablePlugin,
): Extract<PluginTable, { kind: 'problem' }> | undefined {
  const say = (reason: string, providerId?: string) => ({
    kind: 'problem' as const,
    reason,
    ...(providerId ? { providerId } : {}),
  })
  const host = native.hostContext()
  const status = native.getStatuses().find((item) => item.providerId === id)
  if (!status) {
    const plugins = (host.app as unknown as Plugins).plugins
    if (plugins?.enabledPlugins?.has(id))
      return say(
        L({
          ko: `${name} 플러그인이 표 읽기 도구를 내놓지 않는다. 플러그인을 새 판으로 올린다.`,
          en: `The ${name} plugin offers no table reading tool. Update ${name}.`,
        }),
      )
    return say(
      plugins?.manifests?.[id]
        ? L({
            ko: `${name} 플러그인이 꺼져 있다. 사용자가 켜야 이 파일의 표를 읽을 수 있다.`,
            en: `The ${name} plugin is turned off. The user has to turn it on to read tables of this file.`,
          })
        : L({
            ko: `${name} 플러그인이 없다. 사용자가 설치하고 켜야 이 파일의 표를 읽을 수 있다.`,
            en: `The ${name} plugin is not installed. The user has to install and enable it to read tables of this file.`,
          }),
    )
  }
  if (status.state === 'pending')
    return say(
      L({
        ko: `${name}의 도구가 승인 대기 중이다. 사용자가 Verbex 설정에서 승인해야 한다.`,
        en: `The tools of ${name} wait for approval. The user has to approve them in Verbex settings.`,
      }),
    )
  if (status.state === 'reapproval')
    return say(
      L({
        ko: `${name} 플러그인이 바뀌어 다시 승인해야 한다. 사용자가 Verbex 설정에서 승인한다.`,
        en: `${name} has changed and needs approval again, in Verbex settings.`,
      }),
    )
  if (status.state === 'disabled')
    return say(
      L({
        ko: `${name}의 도구가 Verbex 설정에서 꺼져 있다. 사용자가 켜야 한다.`,
        en: `The tools of ${name} are turned off in Verbex settings. The user has to turn them on.`,
      }),
    )
  if (status.state === 'error')
    return say(
      L({
        ko: `${name}에 연결하지 못했다: ${status.message.slice(0, 200)}`,
        en: `Could not connect to ${name}: ${status.message.slice(0, 200)}`,
      }),
      id,
    )
  const hidden = status.unavailableTools?.find((item) => item.name === tool)
  if (hidden)
    return say(
      L({
        ko: `${name}의 ${tool} 도구를 지금 쓸 수 없다: ${hidden.reason.slice(0, 200)}`,
        en: `The ${tool} tool of ${name} cannot be used now: ${hidden.reason.slice(0, 200)}`,
      }),
      id,
    )
  if (!status.descriptor?.tools.some((item) => item.name === tool))
    return say(
      L({
        ko: `${name} 플러그인에 ${tool} 도구가 없다. 플러그인을 새 판으로 올린다.`,
        en: `The ${name} plugin has no ${tool} tool. Update ${name}.`,
      }),
    )
  if (host.isCurrent(id, tool)) return undefined
  return say(
    host.isCurrent(id)
      ? L({
          ko: `${name}의 ${tool} 도구가 Verbex 설정에서 꺼져 있다. 사용자가 켜야 한다.`,
          en: `The ${tool} tool of ${name} is turned off in Verbex settings. The user has to turn it on.`,
        })
      : L({
          ko: `${name}의 상태가 방금 바뀌었다. 다시 실행한다.`,
          en: `The state of ${name} has just changed. Run again.`,
        }),
  )
}
