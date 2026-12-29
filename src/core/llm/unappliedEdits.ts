import { modelMarker } from '../../i18n/modelMarkers'
import { L } from '../../i18n/modelText'
import { normalizeVaultPathKey } from '../../security/vaultPathPolicy'
import type { ToolCallRequest } from '../../types/tool-call.types'

import { mutationCallTarget } from './mutationFailureFacts'
import type { AgentToolOutcome } from './toolOutcome'

const EDIT_TOOLS = new Set([
  'write_file',
  'update_file',
  'replace_in_file',
  'insert_in_note',
  'patch_section',
  'update_frontmatter',
  'transform_large_file',
])

type SaveSpec = {
  arg: 'path' | 'draft_path'
  kind: 'note' | 'document'
}

const SAVE_TOOLS: Record<string, SaveSpec> = {
  'plg__md-to-hwpx__export_note': { arg: 'path', kind: 'note' },
  'plg__hwp-hands__save_document': { arg: 'path', kind: 'document' },
  produce_format_reuse: { arg: 'draft_path', kind: 'note' },
}

type UnappliedReason = 'not_applied' | 'user_rejected' | 'partial'

type UnappliedEdit = {
  tool: string
  reason: UnappliedReason
}

function shortToolName(name: string): string {
  const match = /^plg__.+?__(.+)$/.exec(name)
  return match ? match[1] : name
}

function argument(call: ToolCallRequest, name: string): unknown {
  try {
    const args: unknown = JSON.parse(call.arguments ?? '{}')
    return args && typeof args === 'object'
      ? (args as Record<string, unknown>)[name]
      : undefined
  } catch {
    return undefined
  }
}

/** The note is then the text the model wrote, whatever failed before. */
export function replacesWholeFile(call: ToolCallRequest): boolean {
  return (
    call.name === 'write_file' ||
    (call.name === 'update_file' && argument(call, 'append') !== true)
  )
}

/** The key of an edited file. write_file adds .md to a name without an extension. */
function editedFile(call: ToolCallRequest): string | undefined {
  const target = mutationCallTarget(call)
  return target && !/[^/]\.[^./\s]+$/.test(target) ? `${target}.md` : target
}

/** A document edit that first asks for a read changes nothing and has no scope. */
function isEdit(call: ToolCallRequest, outcome: AgentToolOutcome): boolean {
  return (
    EDIT_TOOLS.has(call.name) ||
    outcome.mutationScope === 'provider_session' ||
    outcome.notApplied === 'observation_step'
  )
}

function holdDisplayText(
  save: string,
  edit: UnappliedEdit,
  path: string,
  kind: SaveSpec['kind'],
): string {
  const marker = {
    ko: modelMarker('harnessFact', 'ko'),
    en: modelMarker('harnessFact', 'en'),
  }
  const retryAsIs =
    kind === 'document'
      ? L({
          ko: `지금 판 그대로 저장하려는 것이면 ${save}만 다시 호출하세요.`,
          en: `To save the document as it is now, call only ${save} again.`,
        })
      : L({
          ko: `지금 판 그대로 만들려는 것이면 ${save}만 다시 호출하세요.`,
          en: `To make the file from the note as it is now, call only ${save} again.`,
        })

  if (edit.reason === 'user_rejected') {
    return L({
      ko: `${marker.ko} ${save}를 실행하지 않았습니다. 같은 응답에서 먼저 부른 ${edit.tool}의 수정을 사용자가 거절했습니다(\`${path}\`). ${retryAsIs}`,
      en: `${marker.en} ${save} was not executed: the user rejected the change of ${edit.tool} to \`${path}\`, called earlier in the same response. ${retryAsIs}`,
    })
  }
  if (edit.reason === 'partial') {
    return L({
      ko: `${marker.ko} ${save}를 실행하지 않았습니다. 같은 응답에서 먼저 부른 ${edit.tool}의 수정을 사용자가 일부만 적용했습니다(\`${path}\`). ${retryAsIs}`,
      en: `${marker.en} ${save} was not executed: the user applied only part of the change of ${edit.tool} to \`${path}\`, called earlier in the same response. ${retryAsIs}`,
    })
  }
  const fix =
    kind === 'document'
      ? L({
          ko: `문서를 고친 뒤 ${save}를 다시 호출하세요.`,
          en: `Fix the document and then call ${save} again.`,
        })
      : L({
          ko: `노트를 고친 뒤 ${save}를 다시 호출하세요.`,
          en: `Fix the note and then call ${save} again.`,
        })
  return L({
    ko: `${marker.ko} ${save}를 실행하지 않았습니다. 같은 응답에서 먼저 부른 ${edit.tool}의 수정이 \`${path}\`에 적용되지 않았습니다. ${fix} ${retryAsIs}`,
    en: `${marker.en} ${save} was not executed: the change of ${edit.tool}, called earlier in the same response, was not applied to \`${path}\`. ${fix} ${retryAsIs}`,
  })
}

/**
 * Tracks edits that did not fully apply within a single response so a later
 * save in the same response does not export or commit an unchanged source.
 */
export class UnappliedEdits {
  private readonly edits = new Map<string, UnappliedEdit>()

  /** Remember how an edit ended. */
  observe(call: ToolCallRequest, outcome: AgentToolOutcome): void {
    if (!isEdit(call, outcome)) return
    const target = editedFile(call)
    if (!target) return
    if (
      outcome.status === 'failed' ||
      outcome.status === 'rejected' ||
      outcome.mutation === 'partial'
    ) {
      this.edits.set(target, {
        tool: shortToolName(call.name),
        reason: outcome.userRejected
          ? 'user_rejected'
          : outcome.mutation === 'partial'
            ? 'partial'
            : 'not_applied',
      })
      return
    }
    if (
      replacesWholeFile(call) &&
      outcome.status === 'succeeded' &&
      outcome.mutation === 'applied'
    ) {
      this.edits.delete(target)
    }
  }

  /** The result to return instead of running a save whose source was not edited, or undefined. */
  hold(call: ToolCallRequest): AgentToolOutcome | undefined {
    if (!Object.hasOwn(SAVE_TOOLS, call.name)) return undefined
    const spec = SAVE_TOOLS[call.name]
    const rawPath = argument(call, spec.arg)
    if (typeof rawPath !== 'string') return undefined
    const edit = this.edits.get(normalizeVaultPathKey(rawPath.trim()))
    if (!edit) return undefined
    return {
      status: 'failed',
      terminal: false,
      mutation: 'none',
      mutationScope: 'none',
      notExecuted: 'failed_edit',
      notApplied: 'not_executed',
      displayText: holdDisplayText(
        shortToolName(call.name),
        edit,
        rawPath,
        spec.kind,
      ),
    }
  }
}
