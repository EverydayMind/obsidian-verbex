import { createHash } from '../../../platform/node/api'

/**
 * The text of a chunk as the model gets it. Notes and text files are preceded
 * by their name; tables carry their own text and documents already start with
 * a line that names the file.
 */
export function textForEmbedding(chunk: {
  path: string
  content: string
  embedText?: string
}): string {
  if (chunk.embedText) return chunk.embedText
  if (!/\.(md|txt)$/i.test(chunk.path)) return chunk.content
  const name = chunk.path
    .slice(chunk.path.lastIndexOf('/') + 1)
    .replace(/\.[^.]+$/, '')
  return `${name}\n${chunk.content}`
}

/** Equal hashes mean that a stored vector was made from the same text. */
export function embeddingTextHash(
  modelId: string,
  dimension: number,
  destination: string,
  text: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify([1, modelId, dimension, destination, text]))
    .digest('hex')
    .slice(0, 32)
}
