import type { App } from 'obsidian'

import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import {
  NOTE_RESULT_MAX_BYTES,
  type NoteCalculationOptions,
  noteResultCheckpoint,
} from '../tools/noteResultCalculation'

import { type NoteBlock, compareBlocks, splitBlocks } from './noteBlocks'
import {
  backlinkers,
  conflictingScalars,
  readFrontmatter,
  referencedAnchors,
} from './tidyVault'

function blockLocations(path: string, content: string, offset: number) {
  const starts = [0]
  const previous = ['']
  for (
    let index = content.indexOf('\n');
    index !== -1;
    index = content.indexOf('\n', index + 1)
  ) {
    const line = content
      .slice(starts[starts.length - 1], index)
      .replace(/\r$/, '')
    previous.push(line.trim() ? line : previous[previous.length - 1])
    starts.push(index + 1)
  }
  return (block: NoteBlock) => {
    let low = 0
    let high = starts.length
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2)
      if (starts[mid] <= block.start + offset) low = mid
      else high = mid
    }
    return {
      kind: block.kind,
      text: block.blockId
        ? block.text.replace(/\s\^[A-Za-z0-9-]+\s*$/, '')
        : block.text,
      location: {
        path,
        line: low + 1,
        raw: content
          .slice(
            starts[low],
            starts[low + 1] === undefined ? undefined : starts[low + 1] - 1,
          )
          .replace(/\r$/, ''),
        previous: previous[low],
      },
    }
  }
}

export async function compareNotesForPeople(
  app: App,
  aPath: string,
  bPath: string,
  options: NoteCalculationOptions = {},
) {
  if (aPath === bPath) return { status: 'same' as const }
  const aFile = app.vault.getFileByPath(aPath)
  const bFile = app.vault.getFileByPath(bPath)
  if (
    aFile?.extension.toLowerCase() !== 'md' ||
    bFile?.extension.toLowerCase() !== 'md'
  )
    return { status: 'unavailable' as const }
  if (Math.max(aFile.stat.size, bFile.stat.size) > NOTE_RESULT_MAX_BYTES)
    return { status: 'tooLarge' as const }

  const checkpoint = noteResultCheckpoint(options)
  const encoder = new TextEncoder()
  options.signal?.throwIfAborted()
  const rawA = await app.vault.cachedRead(aFile)
  await checkpoint()
  if (encoder.encode(rawA).length > NOTE_RESULT_MAX_BYTES)
    return { status: 'tooLarge' as const }
  const a = rawA.replace(/^\uFEFF/, '')
  const aBlocks = splitBlocks(a)
  const aProps = readFrontmatter(a)
  const locateA = blockLocations(aPath, rawA, rawA.length - a.length)
  await checkpoint()
  options.onProgress?.(1, 2)

  options.signal?.throwIfAborted()
  const rawB = await app.vault.cachedRead(bFile)
  await checkpoint()
  if (encoder.encode(rawB).length > NOTE_RESULT_MAX_BYTES)
    return { status: 'tooLarge' as const }
  const b = rawB.replace(/^\uFEFF/, '')
  const bBlocks = splitBlocks(b)
  const bProps = readFrontmatter(b)
  const locateB = blockLocations(bPath, rawB, rawB.length - b.length)
  const byNorm = new Map<string, NoteBlock[]>()
  for (const block of bBlocks) {
    const matches = byNorm.get(block.norm) ?? []
    matches.push(block)
    byNorm.set(block.norm, matches)
  }
  await checkpoint()
  options.onProgress?.(2, 2)
  options.signal?.throwIfAborted()
  const comparison = compareBlocks(
    aBlocks,
    bBlocks,
    referencedAnchors(app, aPath),
  )
  const same = [
    ...comparison.identical.map((block) => ({ block, anchor: undefined })),
    ...comparison.protectedDuplicates,
  ].sort((left, right) => left.block.start - right.block.start)
  const result = {
    status: 'ok' as const,
    aCount: aBlocks.length,
    bCount: bBlocks.length,
    aBacklinks: backlinkers(app, aPath).length,
    bBacklinks: backlinkers(app, bPath).length,
    privateCount: [aPath, bPath].filter(isAiPrivatePath).length,
    same: same.map(({ block, anchor }) => {
      const matches = byNorm.get(block.norm)
      if (!matches) throw new Error('Compared block is missing from the target')
      return {
        a: locateA(block),
        b: locateB(matches[0]),
        bCount: matches.length,
        anchor,
      }
    }),
    onlyA: comparison.onlyInSource.map(locateA),
    onlyB: comparison.onlyInTarget.map(locateB),
    // The merge rule ignores an empty value on the target side; a person
    // comparing two notes sees the same differences whichever note is A.
    properties: [
      ...new Set([
        ...conflictingScalars(bProps, aProps),
        ...conflictingScalars(aProps, bProps),
      ]),
    ].map((key) => ({
      key,
      a: String(aProps[key]),
      b: String(bProps[key]),
    })),
  }
  await checkpoint()
  return result
}

export type NotePairResult = Awaited<ReturnType<typeof compareNotesForPeople>>
