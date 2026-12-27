import {
  TOOL_REGISTRY,
  canonicalToolName,
} from '../core/tools/toolCatalogRegistry'
import { type ModelLocale, getModelLocale } from '../i18n/modelLocale'
import { L } from '../i18n/modelText'

/**
 * Enforcement of skill frontmatter scoping fields: `applies_to` (which editor
 * contexts the skill is written for) and `allowed-tools` (in Agent Skills, a
 * list of pre-approved tools the skill may use without asking).
 *
 * `applies_to` filters out a skill when the active editor context is known and
 * excluded. For `allowed-tools`, Verbex keeps the restriction directive only
 * when every listed name is a Verbex tool; treating a list that includes
 * another app's tool names as a restriction prevents the skill from saving its
 * output.
 */

/**
 * Maps an active file's extension to the `applies_to` context vocabulary used in
 * skill frontmatter (`markdown` / `canvas` / `base` / `hwp` / `hwpx`). Returns null for an
 * unknown or absent extension, which callers treat as "context unknown — do not
 * filter", so a skill is never suppressed just because the active file type
 * could not be classified.
 */
export function contextTypeFromExtension(
  extension?: string | null,
): string | null {
  if (!extension) {
    return null
  }
  switch (
    extension
      .trim()
      .toLowerCase()
      .replace(/^(?:\*\.)|^\./, '')
  ) {
    case 'md':
    case 'markdown':
      return 'markdown'
    case 'canvas':
      return 'canvas'
    case 'base':
      return 'base'
    case 'hwp':
      return 'hwp'
    case 'hwpx':
      return 'hwpx'
    default:
      return null
  }
}

/**
 * Whether a skill applies in the active editor context. A skill with no
 * `applies_to` (or an empty list) is unscoped and always applies. When the skill
 * declares contexts, it applies only if the active context is one of them — but
 * an unknown active context (null) never suppresses the skill, so the gate is
 * conservative: it only drops a skill when the active file type is known and the
 * author explicitly excluded it.
 */
export function skillAppliesToContext(
  appliesTo: string[] | undefined,
  activeContextType: string | null | undefined,
): boolean {
  if (!appliesTo || appliesTo.length === 0) {
    return true
  }
  if (!activeContextType) {
    return true
  }
  const normalize = (type: string) =>
    contextTypeFromExtension(type) ?? type.trim().toLowerCase()
  const normalized = normalize(activeContextType)
  return appliesTo.some((type) => normalize(type) === normalized)
}

/** Plugin, MCP and connector tools are `server__tool`; `mcp__…` is another app's form. */
const SERVER_TOOL = /^(?!mcp__)[\w-]+__[\w-]+$/

function isVerbexToolName(name: string): boolean {
  return (
    (Object.hasOwn(TOOL_REGISTRY, name) && TOOL_REGISTRY[name].agentCallable) ||
    SERVER_TOOL.test(name)
  )
}

/**
 * A model-visible directive limiting a skill's own procedure to its declared
 * `allowed-tools`, or null when the list is absent, empty, or includes any
 * non-Verbex tool name. In Agent Skills, `allowed-tools` names tools that may
 * run without asking rather than an exclusive limit, so reading a list with
 * another app's tool names as a restriction stops the skill from saving its
 * output. Recognizing plugins and connectors by name shape keeps the result
 * unchanged when a plugin is disabled.
 */
export function allowedToolsDirective(
  allowedTools: string[] | undefined,
  locale: ModelLocale = getModelLocale(),
): string | null {
  const tools = [
    ...new Set(
      (allowedTools ?? [])
        .map((tool) => canonicalToolName(tool.trim()))
        .filter(Boolean),
    ),
  ]
  if (tools.length === 0 || !tools.every(isVerbexToolName)) {
    return null
  }
  return L(
    {
      ko: `[도구 제한] 이 Skill의 절차에는 다음 도구만 사용하세요: ${tools.join(', ')}. 요청의 다른 부분에는 이 요청에 있는 다른 도구를 그대로 사용하세요.`,
      en: `[Tool restriction] For this Skill's own procedure, use only these tools: ${tools.join(', ')}. For the other parts of the request, use the other tools in this request as usual.`,
    },
    locale,
  )
}
