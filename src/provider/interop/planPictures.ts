import type { App } from 'obsidian'
import { z } from 'zod'

import { L } from '../../i18n/modelText'
import { assertNotAiPrivate } from '../../security/aiPrivateRefusal'
import { assertUserVaultPath } from '../../security/vaultPathPolicy'

const changedKo = '그림 파일이 변경됐다.'
const unverifiedKo = '그림 파일을 확인할 수 없다.'
const dimensions = {
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  widthPx: z.number().int().nonnegative(),
  heightPx: z.number().int().nonnegative(),
  description: z.string().optional(),
}
export const oldPicture = z.object({
  ...dimensions,
  location: z.string().min(1),
})
export const newPicture = z.object({
  ...dimensions,
  path: z.string().min(1).max(4096),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive().max(10485760),
  widthPx: z.number().int().positive().max(100000),
  heightPx: z.number().int().positive().max(100000),
  widthBasis: z.enum(['requested', 'previous', 'body', 'fallback']),
})
export function checkPicturePath(app: App, path: string) {
  const normalized = assertUserVaultPath(app, path)
  if (
    path
      .replaceAll('\\', '/')
      .split('/')
      .some((p) => p.startsWith('.') || /[. ]$/.test(p)) ||
    path.includes(':')
  )
    throw Error('Invalid Vault image path.')
  assertNotAiPrivate(normalized)
  return normalized
}
export type LocalPicture = { blob?: Blob; error?: string }
export async function verifyPicture(
  app: App,
  p: z.infer<typeof newPicture>,
): Promise<LocalPicture> {
  try {
    const path = checkPicturePath(app, p.path)
    const file = app.vault.getFileByPath(path)
    if (!file || !/[.](png|jpe?g|bmp|gif)$/i.test(path)) throw Error()
    if (file.stat.size !== p.bytes)
      return {
        error: L({
          ko: changedKo,
          en: 'The image file changed.',
        }),
      }
    const data = await app.vault.readBinary(file)
    const hash = await crypto.subtle.digest('SHA-256', data)
    const hex = Array.from(new Uint8Array(hash), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    if (data.byteLength === p.bytes && hex === p.sha256)
      return {
        blob: new Blob([data], {
          type:
            'image/' + file.extension.toLowerCase().replace(/^jpg$/, 'jpeg'),
        }),
      }
    return {
      error: L({ ko: changedKo, en: 'The image file changed.' }),
    }
  } catch {
    return {
      error: L({
        ko: unverifiedKo,
        en: 'The image file could not be verified.',
      }),
    }
  }
}
