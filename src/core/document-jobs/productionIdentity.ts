export type ProductionKey = {
  jobId: string
  draftPath: string
  draftSha256: string
  derivationSha256?: string
  templateSha256?: string
  outputPath: string
}
export const productionId = (key: ProductionKey) =>
  JSON.stringify([
    key.jobId,
    key.draftPath,
    key.draftSha256,
    ...(key.templateSha256
      ? ['template', key.templateSha256]
      : [key.derivationSha256]),
    key.outputPath,
  ])
