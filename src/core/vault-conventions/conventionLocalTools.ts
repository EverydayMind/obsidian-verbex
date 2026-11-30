import { L } from '../../i18n/modelText'
import { assertUserVaultPath } from '../../security/vaultPathPolicy'
import type { VerbexSettings } from '../../settings/schema/setting.types'
import { resolveLoadedSettings } from '../../settings/schema/settings'
import {
  type ToolArgs,
  type ToolExecutionContext,
  type ToolResult,
  changeHelper,
} from '../tools/localToolCommon'

import { conventionEditSummary } from './conventionEditSummary'
import {
  type ConventionEdit,
  applyConventionEdits,
  conventionEditSchema,
} from './conventionsEdit'
import {
  VAULT_CONVENTIONS_PATH,
  serializeVaultConventions,
} from './conventionsSchema'
import { conventionFileStatus } from './conventionsText'
import {
  missingConventionTarget,
  vaultFolderPaths,
} from './conventionToolTargets'
import { readConventionTool } from './readConventionTool'
import type {
  RegisteredConventionsRead,
  VaultConventionsService,
} from './VaultConventionsService'

function notApplied(reason: string): ToolResult {
  return {
    kind: 'error',
    message: L({
      ko: '볼트 관행 변경을 적용하지 않았습니다. ' + reason,
      en: 'Vault convention changes were not applied. ' + reason,
    }),
  }
}

function register(
  args: ToolArgs,
  ctx: ToolExecutionContext,
  file: RegisteredConventionsRead,
): ToolResult {
  if (file.status !== 'ok' && file.status !== 'missing') {
    const status = conventionFileStatus(file.status)
    return notApplied(
      L({
        ko: `관행 파일을 읽을 수 없습니다(${status}).`,
        en: `The conventions file could not be read (${status}).`,
      }) +
        ' ' +
        (file.status === 'unknown_version'
          ? L({
              ko: '사용자에게 Verbex를 업데이트하게 하세요.',
              en: 'Ask the user to update Verbex.',
            })
          : L({
              ko: '사용자에게 설정 › 채팅 › 볼트 관행에서 파일을 확인하게 하세요.',
              en: 'Ask the user to inspect the file in Settings › Chat › Vault conventions.',
            })),
    )
  }
  if (!Array.isArray(args.entries))
    return notApplied(
      L({
        ko: 'entries에 편집 목록을 넣습니다.',
        en: 'Pass an array of edits in entries.',
      }),
    )
  const before = file.status === 'ok' ? file.doc : null
  const result = applyConventionEdits(before, args.entries as ConventionEdit[])
  if (!result.ok)
    return notApplied(
      result.errors
        .map(({ index, field, message }) => {
          const item = index >= 0 ? `entries[${index}].${field}` : field
          return L({
            ko: `${item}을(를) 확인합니다. ${message}`,
            en: `Check ${item}. ${message}`,
          })
        })
        .join('\n'),
    )
  const edits = args.entries.map((entry) => conventionEditSchema.parse(entry))
  for (const edit of edits) {
    if (edit.remove) continue
    const folder =
      edit.kind === 'folder'
        ? edit.path
        : edit.kind === 'property'
          ? edit.folder
          : undefined
    if (!folder || ctx.app.vault.getFolderByPath?.(folder)) continue
    const folders = vaultFolderPaths(ctx.app)
    if (!folders.includes(folder))
      return notApplied(missingConventionTarget('folder', folder, folders))
  }
  const after = serializeVaultConventions(result.doc)
  if (
    after === file.sourceText ||
    (before === null &&
      !result.doc.folders.length &&
      !result.doc.properties.length &&
      !result.doc.tags.length &&
      !result.doc.rules.length)
  )
    return {
      kind: 'read',
      text: L({
        ko: '볼트 관행에서 바뀐 것이 없습니다.',
        en: 'No vault conventions changed.',
      }),
    }

  const op = file.status === 'ok' ? 'modify' : 'create'
  return changeHelper('register_vault_conventions', {
    kind: op === 'create' ? 'create' : 'body',
    op,
    path: VAULT_CONVENTIONS_PATH,
    before: file.sourceText,
    after,
    approvalMode: 'whole_change',
    resultSummary: conventionEditSummary(edits, before, result.doc),
  })
}

export async function executeConventionTool(
  tool: string,
  args: ToolArgs,
  ctx: ToolExecutionContext,
  service: VaultConventionsService,
  settings?: () => VerbexSettings,
): Promise<ToolResult> {
  ctx.signal?.throwIfAborted()
  // The registered file still obeys the reserved Obsidian config directory.
  assertUserVaultPath(ctx.app, VAULT_CONVENTIONS_PATH)
  const file = await service.readRegistered()
  ctx.signal?.throwIfAborted()
  return tool === 'register_vault_conventions'
    ? register(args, ctx, file)
    : readConventionTool(
        ctx.app,
        args,
        file,
        service.getAnalysis(settings?.() ?? resolveLoadedSettings({})),
      )
}
