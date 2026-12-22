/**
 * The limit for use through a ChatGPT plan is not published. This is the
 * smallest published input limit of the current GPT-5 and GPT-6 models.
 */
export const CHATGPT_PLAN_CONTEXT_WINDOW = 272_000

const OPENAI_CONTEXT_WINDOWS = new Map<string, number>([
  ['gpt-6.3-astra', 1_050_000],
  ['gpt-6.2-sol', 1_050_000],
  ['gpt-6.1-sol', 1_050_000],
  ['gpt-6.1-terra', 1_050_000],
  ['gpt-6-luna', 1_050_000],
  ['gpt-6-sol', 1_050_000],
  ['gpt-6-astra', 1_050_000],
  ['gpt-5.6', 1_050_000],
  ['gpt-5.6-sol', 1_050_000],
  ['gpt-5.5', 1_050_000],
  ['gpt-5.4', 1_050_000],
  ['gpt-4.1', 1_047_576],
  ['gpt-4.1-mini', 1_047_576],
  // These models publish a separate 272,000-token input limit.
  ['gpt-5.4-mini', 272_000],
  ['gpt-5.4-nano', 272_000],
  ['gpt-5.2', 272_000],
  ['gpt-5.1', 272_000],
])

export function lookupOpenAIContextWindow(model: string): number | undefined {
  return OPENAI_CONTEXT_WINDOWS.get(model.replace(/-\d{4}-\d{2}-\d{2}$/, ''))
}
