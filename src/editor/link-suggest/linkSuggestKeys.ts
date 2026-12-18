// Pure key-binding rules for the link suggestion popup. No DOM, no CodeMirror.
// Bindings use CodeMirror key names in canonical form:
// `[Alt-][Ctrl-][Meta-][Shift-]<key>`, each modifier at most once.

export const LINK_SUGGEST_KEY_ACTIONS = [
  'trigger',
  'next',
  'previous',
  'accept',
] as const

export type LinkSuggestKeyAction = (typeof LINK_SUGGEST_KEY_ACTIONS)[number]
export type LinkSuggestPlatform = 'mac' | 'other'
/** null = the platform default, '' = unused, anything else = a binding. */
export type LinkSuggestStoredKeys = Record<LinkSuggestKeyAction, string | null>
export type LinkSuggestResolvedKeys = Record<LinkSuggestKeyAction, string>

export type LinkSuggestKeyEventInfo = {
  key: string
  keyCode: number
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  isComposing?: boolean
  altGraph?: boolean // from `getModifierState('AltGraph')`
}

export type LinkSuggestRecordFailure =
  | 'composing'
  | 'modifier_only'
  | 'cancel'
  | 'needs_modifier'
  | 'mac_option_char'
  | 'unsupported'
export type LinkSuggestRecordResult =
  | { ok: true; candidates: string[] }
  | { ok: false; reason: LinkSuggestRecordFailure }

const NAMED_KEY =
  /^(Enter|Tab|Space|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right))$/
const MODIFIER_ONLY =
  /^(Shift|Control|Alt|Meta|AltGraph|CapsLock|NumLock|ScrollLock|HangulMode|HanjaMode|OS|Super|Hyper|Fn|FnLock)$/
// w3c-keyname's `base` table: keyCode -> US layout key (CodeMirror's fallback).
const BASE = new Map(
  "59:; 61:= 173:- 186:; 187:= 188:, 189:- 190:. 191:/ 192:` 219:[ 220:\\ 221:] 222:'"
    .split(' ')
    .map((pair) => [Number.parseInt(pair, 10), pair.slice(-1)]),
)
for (let i = 0; i < 10; i += 1) {
  BASE.set(48 + i, String(i)).set(96 + i, String(i))
}
for (let i = 0; i < 26; i += 1) BASE.set(65 + i, String.fromCharCode(97 + i))
const ARROW_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']

type ParsedBinding = Record<'alt' | 'ctrl' | 'meta' | 'shift', boolean> & {
  key: string
}

function parseBinding(binding: string): ParsedBinding | null {
  const m = /^(Alt-)?(Ctrl-)?(Meta-)?(Shift-)?(.+)$/.exec(binding)
  if (!binding || !m) return null
  return { alt: !!m[1], ctrl: !!m[2], meta: !!m[3], shift: !!m[4], key: m[5] }
}

const isFunctionKey = (key: string) => /^F([1-9]|1\d|2[0-4])$/.test(key)
const isAsciiChar = (key: string) => /^[!-~]$/.test(key)
const isCharKey = (key: string) => isAsciiChar(key) && !/[A-Z]/.test(key)

export function defaultLinkSuggestKey(
  action: LinkSuggestKeyAction,
  platform: LinkSuggestPlatform,
): string {
  if (action === 'trigger') return platform === 'mac' ? 'Ctrl-/' : 'Alt-/'
  if (action === 'next') return 'Alt-ArrowDown'
  return action === 'previous' ? 'Alt-ArrowUp' : 'Enter'
}

export function resolveLinkSuggestKeys(
  stored: Partial<Record<LinkSuggestKeyAction, string | null>>,
  platform: LinkSuggestPlatform,
): LinkSuggestResolvedKeys {
  const out = {} as LinkSuggestResolvedKeys
  for (const action of LINK_SUGGEST_KEY_ACTIONS) {
    out[action] = stored[action] ?? defaultLinkSuggestKey(action, platform)
  }
  return out
}

export function isValidLinkSuggestBinding(
  value: unknown,
  action: LinkSuggestKeyAction,
): boolean {
  if (typeof value !== 'string') return false
  if (value === '') return true
  const parsed = parseBinding(value)
  if (!parsed) return false
  const { key } = parsed
  const hasModifier = parsed.alt || parsed.ctrl || parsed.meta
  if (isCharKey(key)) return hasModifier
  const fKey = isFunctionKey(key)
  if (!fKey && !NAMED_KEY.test(key)) return false
  // `trigger` always intercepts, so it needs a modifier or an F key.
  return action !== 'trigger' || hasModifier || fKey
}

function modifierPrefix(e: LinkSuggestKeyEventInfo, withShift: boolean) {
  return (
    (e.altKey ? 'Alt-' : '') +
    (e.ctrlKey ? 'Ctrl-' : '') +
    (e.metaKey ? 'Meta-' : '') +
    (withShift && e.shiftKey ? 'Shift-' : '')
  )
}

/** Recording candidates, in the order CodeMirror would look the key up. */
export function bindingCandidatesFromKeyEvent(
  e: LinkSuggestKeyEventInfo,
  platform: LinkSuggestPlatform,
): LinkSuggestRecordResult {
  const fail = (reason: LinkSuggestRecordFailure) =>
    ({ ok: false, reason }) as const
  if (e.isComposing || e.keyCode === 229) return fail('composing')
  if (/^(Process|Unidentified|Dead)$/.test(e.key)) return fail('composing')
  if (MODIFIER_ONLY.test(e.key)) return fail('modifier_only')
  const bare = !(e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)
  if (e.key === 'Escape' && bare) return fail('cancel')

  if (e.key.length === 1 && e.key !== ' ') {
    if (!(e.altKey || e.ctrlKey || e.metaKey)) return fail('needs_modifier')
    if (e.altGraph) return fail('unsupported')
    if (platform === 'mac' && e.altKey && !e.ctrlKey && !e.metaKey) {
      return fail('mac_option_char')
    }
    const candidates: string[] = []
    const base = BASE.get(e.keyCode)
    const windowsCtrlAlt = platform === 'other' && e.ctrlKey && e.altKey
    if (base && base !== e.key && !windowsCtrlAlt) {
      candidates.push(modifierPrefix(e, true) + base)
    }
    if (isAsciiChar(e.key)) candidates.push(modifierPrefix(e, false) + e.key)
    return candidates.length > 0
      ? { ok: true, candidates: [...new Set(candidates)] }
      : fail('unsupported')
  }

  const name = e.key === ' ' ? 'Space' : e.key
  return NAMED_KEY.test(name) || isFunctionKey(name)
    ? { ok: true, candidates: [modifierPrefix(e, true) + name] }
    : fail('unsupported')
}

function modifierLabels(p: ParsedBinding, platform: LinkSuggestPlatform) {
  const mac = platform === 'mac'
  return [
    p.alt && (mac ? 'Option' : 'Alt'),
    p.ctrl && 'Ctrl',
    p.meta && (mac ? 'Cmd' : 'Win'),
    p.shift && 'Shift',
  ].filter((label): label is string => !!label)
}

export function formatLinkSuggestBinding(
  binding: string,
  platform: LinkSuggestPlatform,
): string {
  const parsed = parseBinding(binding)
  if (!parsed) return ''
  const key =
    '↑↓←→'[ARROW_KEYS.indexOf(parsed.key)] ??
    (parsed.key.length === 1 ? parsed.key.toUpperCase() : parsed.key)
  return [...modifierLabels(parsed, platform), key].join('+')
}

export function formatMoveHint(
  previous: string,
  next: string,
  platform: LinkSuggestPlatform,
): string {
  const prev = parseBinding(previous)
  const nxt = parseBinding(next)
  if (!prev || !nxt) return formatLinkSuggestBinding(previous || next, platform)
  const labels = modifierLabels(nxt, platform)
  if (
    prev.key === 'ArrowUp' &&
    nxt.key === 'ArrowDown' &&
    labels.join('+') === modifierLabels(prev, platform).join('+')
  ) {
    return [...labels, '↑↓'].join('+')
  }
  const [a, b] = [previous, next].map((k) =>
    formatLinkSuggestBinding(k, platform),
  )
  return `${a} / ${b}`
}

/** Pairs of actions that use the same binding. Unused ('') never conflicts. */
export function findLinkSuggestKeyConflicts(
  resolved: LinkSuggestResolvedKeys,
): [LinkSuggestKeyAction, LinkSuggestKeyAction][] {
  const actions = LINK_SUGGEST_KEY_ACTIONS
  return actions.flatMap((a, i) =>
    actions
      .slice(i + 1)
      .filter((b) => resolved[a] !== '' && resolved[a] === resolved[b])
      .map((b): [LinkSuggestKeyAction, LinkSuggestKeyAction] => [a, b]),
  )
}

/** macOS types a character for Option+letter, so such a binding never fires. */
export function isLikelyUnusableOnPlatform(
  binding: string,
  platform: LinkSuggestPlatform,
): boolean {
  const p = parseBinding(binding)
  return (
    platform === 'mac' && !!p && p.alt && !p.ctrl && !p.meta && isCharKey(p.key)
  )
}
