// Two colons make an inline field of Dataview, which may also stand in brackets.
const MARKED_OWNER_RE =
  /(?:^|[^\p{L}\p{N}_])(?:(?:담당자|담당)(?=[:\s])\s*:{0,2}|(?:owner|assignee)\s*::?)\s*(\[\[[^\]]+\]\]|[^\s,; (📅)\]]+)/giu

function linkName(link: string): string | undefined {
  const [target, alias] = link.split('|')
  const name =
    alias ?? target.split('#')[0].split('/').pop()?.replace(/\.md$/i, '')
  return name?.trim() || undefined
}

type Found = { name: string; linked?: true }

function findOwner(line: string): Found | undefined {
  const body = line.replace(/^\s*[-*+]\s+\[[^\]]\]\s*/, '')
  let hasMarked = false
  let lastLinked: string | undefined
  let lastMarked: string | undefined
  for (const match of body.matchAll(MARKED_OWNER_RE)) {
    hasMarked = true
    const raw = match[1]
    if (raw.startsWith('[[')) {
      const resolved = linkName(raw.slice(2, -2))
      if (resolved) lastLinked = resolved
      lastMarked = resolved
    } else {
      lastMarked = raw
    }
  }
  const marked = lastLinked ?? lastMarked
  if (hasMarked) return marked ? { name: marked } : undefined
  const leading = body.match(/^([^[\]()#:\n]{1,40}):(?!:)/)
  const name = leading?.[1].trim()
  if (name && !/^\d+$/.test(name)) return { name }
  const mention = body.match(/@([^\s,.;:()[\]]+)/)
  if (mention) return { name: mention[1] }
  const link = body.match(/\[\[([^\]]+)\]\]/)
  const target = link && linkName(link[1])
  return target ? { name: target, linked: true } : undefined
}

export function taskOwner(line: string): string | undefined {
  return findOwner(line)?.name
}

/**
 * The owners of tasks that are shown together. A bare link may stand for a meeting or a guideline, so it counts as an
 * owner only when another task names it as one, or when no task names an owner at all.
 */
export function taskOwners(lines: string[]) {
  const found = lines.map(findOwner)
  const named = new Set(
    found.flatMap((owner) => (owner && !owner.linked ? [owner.name] : [])),
  )
  return {
    named: named.size > 0,
    owners: found.map((owner) =>
      owner?.linked && named.size && !named.has(owner.name)
        ? undefined
        : owner?.name,
    ),
  }
}
