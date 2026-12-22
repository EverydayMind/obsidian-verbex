export function toChatGptPlanBody(
  body: Record<string, unknown>,
): Record<string, unknown> {
  const input = Array.isArray(body.input)
    ? body.input.map((item: unknown) => {
        if (
          item &&
          typeof item === 'object' &&
          'role' in item &&
          item.role === 'system'
        ) {
          return { ...item, role: 'developer' }
        }
        return item
      })
    : []
  const tools: unknown[] = Array.isArray(body.tools) ? body.tools : []
  return {
    model: body.model,
    input: tools.length
      ? [
          { type: 'additional_tools', role: 'developer', tools: [...tools] },
          ...input,
        ]
      : input,
    store: false,
    stream: true,
    ...(body.include !== undefined ? { include: body.include } : {}),
    ...(tools.length && body.tool_choice !== undefined
      ? { tool_choice: body.tool_choice }
      : {}),
    ...(body.text !== undefined ? { text: body.text } : {}),
    ...(body.reasoning !== undefined ? { reasoning: body.reasoning } : {}),
  }
}
