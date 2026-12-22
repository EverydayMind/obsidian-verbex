export function countTemplateCommands(text: string): number {
  return (text.match(/<%[\s\S]*?%>/g) ?? []).length
}
