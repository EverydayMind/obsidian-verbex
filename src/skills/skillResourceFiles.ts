import { App, FileSystemAdapter, Platform, TFile } from 'obsidian'

import { READABLE_TEXT_EXTENSIONS } from '../core/tools/localToolCommon'
import { type ModelLocale, getModelLocale } from '../i18n/modelLocale'
import { L } from '../i18n/modelText'
import { nodeFs, nodePath } from '../platform/node/api'
import { isAiPrivatePath } from '../security/aiPrivatePaths'
import {
  type ConfigFolders,
  assertUserVaultPath,
  isAllowedHiddenConfigPath,
} from '../security/vaultPathPolicy'
import type { ChatSkillContextItem } from '../types/chat'

export type SkillResourceFiles = {
  readable: { path: string; relative: string; size?: number }[]
  readableRemaining: number
  unreadable: string[]
  unreadableCount: number
  incomplete: boolean
}

type Realpath = (path: string) => Promise<string>

export function withoutSkillResourceFiles(
  skill: ChatSkillContextItem,
): ChatSkillContextItem {
  const { resourceFiles: _resourceFiles, ...rest } = skill
  return rest
}

export function hydrateSkillResourceFiles(
  items: readonly ChatSkillContextItem[],
  app: App,
  folders: ConfigFolders,
): Promise<ChatSkillContextItem[]> {
  return Promise.all(
    items.map(async (item) => {
      const skill = withoutSkillResourceFiles(item)
      if (!skill.included || skill.origin || skill.unusable) return skill
      const resourceFiles = await listSkillResourceFiles(
        app,
        skill.path,
        folders,
      )
      return resourceFiles ? { ...skill, resourceFiles } : skill
    }),
  )
}

export function skillTextForBudget(
  skill: Pick<
    ChatSkillContextItem,
    'instructions' | 'origin' | 'resourceFiles'
  >,
): string {
  const block =
    !skill.origin && skill.resourceFiles
      ? formatSkillResourceBlock(skill.resourceFiles)
      : ''
  return [skill.instructions, block].filter(Boolean).join('\n\n')
}

export async function listSkillResourceFiles(
  app: App,
  skillPath: string,
  folders: ConfigFolders,
  filesystem?: { realpath: Realpath; basePath: string },
): Promise<SkillResourceFiles | undefined> {
  try {
    skillPath = assertUserVaultPath(app, skillPath)
  } catch {
    return undefined
  }
  if (!/\/skill\.md$/i.test(skillPath)) return undefined
  const root = skillPath.slice(0, skillPath.lastIndexOf('/'))
  const adapter = app.vault.adapter
  const result: SkillResourceFiles = {
    readable: [],
    readableRemaining: 0,
    unreadable: [],
    unreadableCount: 0,
    incomplete: false,
  }
  const { readable: files, unreadable } = result
  let resolveInside: Realpath | undefined
  const seenFolders = new Set<string>()
  try {
    if (
      !filesystem &&
      Platform?.isDesktopApp &&
      typeof FileSystemAdapter === 'function' &&
      adapter instanceof FileSystemAdapter
    ) {
      // Desktop-only Node access follows Obsidian's CJS loader.
      const fs = nodeFs()
      filesystem = {
        realpath: (entry) => fs.promises.realpath(entry),
        basePath: adapter.getBasePath(),
      }
    }
    if (filesystem) {
      const path = nodePath()
      const { realpath, basePath } = filesystem
      const realRoot = await realpath(path.join(basePath, root))
      resolveInside = async (entry) => {
        const resolved = await realpath(path.join(basePath, entry))
        const rel = path.relative(realRoot, resolved)
        const outside = rel === '..' || rel.startsWith(`..${path.sep}`)
        if (!rel || outside || path.isAbsolute(rel)) return ''
        return path.sep === '\\' ? resolved.toLowerCase() : resolved
      }
    }
  } catch {
    return result
  }
  const seenPaths = new Set<string>()
  const queue = [{ path: root, depth: 0 }]
  let visited = 0
  walk: for (const dir of queue) {
    let listing: { files: string[]; folders: string[] }
    try {
      listing = await adapter.list(dir.path)
    } catch {
      result.incomplete = true
      continue
    }
    for (const [raw, folder] of [
      ...listing.files.map((p) => [p, false] as const),
      ...listing.folders.map((p) => [p, true] as const),
    ]) {
      if (visited >= 64) {
        result.incomplete = true
        break walk
      }
      visited++
      let path: string
      let resolved: string | undefined
      try {
        path = assertUserVaultPath(app, raw)
        if (!path.startsWith(`${dir.path}/`) || seenPaths.has(path)) continue
        const rel = path.slice(root.length + 1)
        if (rel.split('/').some((part) => part.startsWith('.'))) continue
        if (path.slice(dir.path.length + 1).includes('/')) continue
        seenPaths.add(path)
        resolved = await resolveInside?.(path)
        if (resolveInside && !resolved) continue
      } catch {
        continue
      }
      if (folder) {
        if (resolved && seenFolders.has(resolved)) continue
        if (dir.depth < 2) {
          if (resolved) seenFolders.add(resolved)
          queue.push({ path, depth: dir.depth + 1 })
        } else result.incomplete = true
        continue
      }
      const rel = path.slice(root.length + 1)
      if (rel.toLowerCase() === 'skill.md' || isAiPrivatePath(path)) continue
      const allowed = isAllowedHiddenConfigPath(app, path, folders)
      const indexed = app.vault.getAbstractFileByPath?.(path)
      const name = path.slice(dir.path.length + 1)
      const dot = name.lastIndexOf('.')
      const extension =
        indexed instanceof TFile
          ? indexed.extension
          : allowed && dot >= 0
            ? name.slice(dot + 1).toLowerCase()
            : ''
      const readable =
        READABLE_TEXT_EXTENSIONS.includes(extension) &&
        (!path.toLowerCase().startsWith('.verbex/') || allowed)
      if (!readable) {
        unreadable.push(rel)
        continue
      }
      let size: number | undefined
      try {
        size = (await adapter.stat?.(path))?.size
      } catch {
        /* size is optional */
      }
      const file = { path, relative: rel }
      files.push(size === undefined ? file : { ...file, size })
    }
  }
  files.sort((a, b) => a.relative.localeCompare(b.relative))
  unreadable.sort((a, b) => a.localeCompare(b))
  result.readable = files.slice(0, 12)
  result.readableRemaining = Math.max(0, files.length - 12)
  result.unreadable = unreadable.slice(0, 3)
  result.unreadableCount = unreadable.length
  return result
}

const quoteResourceName = (value: string): string =>
  `\`${value.replace(/[\p{Cc}\u{2028}\u{2029}\u{200e}\u{200f}\u{202a}-\u{202e}\u{2066}-\u{2069}]/gu, ' ').replace(/`/g, "'")}\``

export function formatSkillResourceBlock(
  list: SkillResourceFiles,
  locale: ModelLocale = getModelLocale(),
): string {
  if (
    !list.readable.length &&
    !list.unreadableCount &&
    !list.incomplete &&
    !list.readableRemaining
  )
    return ''
  const lines = [
    L(
      {
        ko: '이 Skill 폴더의 파일 (위 지침에서 가리킬 때만 열어 보세요; 경로는 볼트 경로입니다):',
        en: "Files in this Skill's folder (open one only when the instructions above point to it; paths are vault paths):",
      },
      locale,
    ),
  ]
  let omitted = list.readableRemaining
  for (const file of list.readable) {
    const line = `- ${quoteResourceName(file.relative)} → ${quoteResourceName(file.path)}${file.size !== undefined ? ` (${(file.size / 1024).toFixed(1)} KB)` : ''}`
    if (lines.join('\n').length + line.length + 200 > 1200) {
      omitted++
      continue
    }
    lines.push(line)
  }
  if (omitted) {
    const label =
      lines.length === 1
        ? L({ ko: '읽을 수 있는 파일', en: 'Readable files' }, locale)
        : L(
            { ko: '그 밖의 읽을 수 있는 파일', en: 'Other readable files' },
            locale,
          )
    lines.push(`${label}: ${omitted}`)
  }
  if (list.unreadableCount) {
    const prefix = L(
      {
        ko: `여기서 열 수 없는 다른 파일: ${list.unreadableCount}`,
        en: `Other files that cannot be opened here: ${list.unreadableCount}`,
      },
      locale,
    )
    const names = list.unreadable.map(quoteResourceName).join(', ')
    lines.push(
      lines.join('\n').length + prefix.length + names.length + 4 < 1150 && names
        ? `${prefix} (${names})`
        : prefix,
    )
  }
  if (list.incomplete)
    lines.push(
      L(
        { ko: '파일이 더 있을 수 있습니다.', en: 'There may be more files.' },
        locale,
      ),
    )
  return lines.join('\n')
}
