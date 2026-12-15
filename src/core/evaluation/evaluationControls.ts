import { t } from '../../i18n'
export function ui(key: string) {
  const path = 'ui.Evaluation.' + key
  const translated = t(path)
  return translated === path ? key : translated
}
export function pick(
  el: HTMLElement,
  label: string,
  options: string[],
  value: string,
  change: (s: string) => void,
) {
  const field = el.createEl('label', { text: label + ' ' }).createEl('select')
  for (const item of options)
    field.createEl('option', { text: item || '—', value: item })
  field.value = value
  field.onchange = () => change(field.value)
  return field
}
export function field(
  el: HTMLElement,
  label: string,
  value: string,
  change: (s: string) => void,
  numeric = false,
) {
  const input = el
    .createEl('label', { text: label + ' ' })
    .createEl('input', { type: numeric ? 'number' : 'text', value })
  input.oninput = () => change(input.value)
  return input
}
