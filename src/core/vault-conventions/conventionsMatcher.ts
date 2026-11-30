import { stripKoreanParticle } from '../rag/bm25'

const COMMON_WORDS = new Set([
  '노트',
  '문서',
  '파일',
  '폴더',
  '자료',
  '내용',
  '관련',
  '정리',
  '작성',
  '목록',
  '새로',
  '하나',
  'note',
  'file',
  'doc',
  'folder',
])
const hasHangul = (word: string) => /\p{Script=Hangul}/u.test(word)
const wordLength = (word: string) => Array.from(word).length
const rawWords = (text: string) =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

function singular(word: string): string {
  if (word.length >= 5 && word.endsWith('ies')) return word.slice(0, -3) + 'y'
  if (/(?:s|sh|ch|x|z)es$/.test(word)) return word.slice(0, -2)
  return word.length > 2 && /[^su]s$/.test(word) ? word.slice(0, -1) : word
}

export function conventionWords(text: string): string[] {
  return rawWords(text)
    .map((word) =>
      hasHangul(word)
        ? stripKoreanParticle(word)
        : /^[a-z]+$/.test(word)
          ? singular(word)
          : word,
    )
    .filter((word) => wordLength(word) >= 2 && !COMMON_WORDS.has(word))
}

function matchesWord(request: string, candidate: string): boolean {
  return (
    request === candidate ||
    (hasHangul(request) &&
      hasHangul(candidate) &&
      (request.startsWith(candidate) || candidate.endsWith(request)))
  )
}

export function conventionMatcher(request: string) {
  const words = conventionWords(request)
  const compact = request.toLowerCase().replace(/\s/g, '')
  const matches = (candidate: string) =>
    words.some((word) => matchesWord(word, candidate))
  const matchesCompact = (label: string, spacedAlias = false) => {
    const tight = label.toLowerCase().replace(/\s/g, '')
    const spaced = /\s/.test(label.trim())
    return (
      hasHangul(label) &&
      (!spaced || spacedAlias) &&
      wordLength(tight) >= (spaced ? 2 : 3) &&
      compact.includes(tight)
    )
  }
  return (
    labels: string[],
    aliases: string[] = [],
    values: string[] = [],
  ): number => {
    let score = 0
    const labelWords = new Set([...labels, ...values].flatMap(conventionWords))
    for (const word of labelWords) {
      if (matches(word)) score += wordLength(word) >= 3 ? 3 : 1
    }
    for (const value of new Set(values)) {
      const terms = conventionWords(value)
      if (terms.length && !terms.some(matches) && matchesCompact(value))
        score += 3
    }
    for (const alias of new Set(aliases)) {
      const terms = conventionWords(alias)
      if (terms.length && (terms.every(matches) || matchesCompact(alias, true)))
        score += 5
    }
    return score
  }
}
