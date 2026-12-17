import * as calculationText from './calculationText'

export function formatNumber(value: number): string {
  const rounded = Number(value.toPrecision(15))
  const normalized = Number.isFinite(rounded) ? rounded : value
  let text = `${Object.is(normalized, -0) ? 0 : normalized}`
  if (!Number.isInteger(value)) text += calculationText.displayValue(value)
  if (Math.abs(value) > 2 ** 53) text += calculationText.precisionLimit()
  return text
}
