import { calculateDate } from './calculateDate'
import { functionError } from './calculateErrors'
import { roundingFunction, statisticalFunction } from './calculateFunctions'
import * as calculationText from './calculationText'
import { Decimal, add, inRange, total } from './decimal'
import { formatNumber } from './numberText'

class Parser {
  private pos = 0
  constructor(private input: string) {}
  private take(token: string): boolean {
    this.space()
    if (!this.input.startsWith(token, this.pos)) return false
    this.pos += token.length
    return true
  }
  private space(): void {
    while (/\s/.test(this.input[this.pos] ?? '')) this.pos++
  }
  private fail(message: string): never {
    const char = this.input[this.pos] ?? calculationText.endMarker()
    throw new Error(calculationText.parseFailure(message, this.pos, char))
  }
  parse(): Decimal {
    const value = this.sum()
    this.space()
    if (this.pos !== this.input.length)
      this.fail(
        this.input[this.pos] === ','
          ? calculationText.thousandsError()
          : calculationText.trailingError(),
      )
    if (!inRange(value)) throw new Error(calculationText.nonfiniteError())
    return value
  }
  private sum(): Decimal {
    let value = this.product()
    for (;;) {
      if (this.take('+')) value = add(value, this.product())
      else if (this.take('-')) value = add(value, this.product().negated())
      else return value
    }
  }
  private product(): Decimal {
    let value = this.unary()
    for (;;) {
      if (this.take('*')) value = value.times(this.unary())
      else if (this.take('/')) {
        const divisor = this.unary()
        if (divisor.isZero())
          throw new Error(calculationText.zeroDivisorError())
        value = value.div(divisor)
      } else return value
    }
  }
  private unary(): Decimal {
    return this.take('-') ? this.unary().negated() : this.power()
  }
  private power(): Decimal {
    const value = this.primary()
    return this.take('^') ? value.pow(this.unary()) : value
  }
  private primary(): Decimal {
    if (this.take('(')) {
      const value = this.sum()
      if (!this.take(')')) this.fail(calculationText.unclosedError())
      return value
    }
    this.space()
    const rest = this.input.slice(this.pos)
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest)
    if (number) {
      this.pos += number[0].length
      const value = new Decimal(number[0])
      if (!value.isFinite() || (value.isZero() && /^[\d.]*[1-9]/.test(rest)))
        throw new Error(calculationText.exponentError())
      return value
    }
    const name = /^[a-z_]+/i.exec(rest)?.[0]
    if (!name) this.fail(calculationText.expectedValueError())
    this.pos += name.length
    if (!this.take('(')) this.fail(calculationText.functionParenError())
    const values: Decimal[] = []
    if (!this.take(')')) {
      do {
        values.push(this.sum())
      } while (this.take(','))
      if (!this.take(')')) this.fail(calculationText.unclosedFunctionError())
    }
    return call(name.toLowerCase(), values)
  }
}

function call(name: string, v: Decimal[]): Decimal {
  if (v.some((value) => !inRange(value)))
    throw new Error(calculationText.nonfiniteError())
  const found = statisticalFunction(name, v) ?? roundingFunction(name, v)
  if (found !== undefined) return found
  if (['sum', 'avg', 'min', 'max'].includes(name) && v.length >= 1) {
    if (name === 'min') return Decimal.min(...v)
    if (name === 'max') return Decimal.max(...v)
    return name === 'avg' ? total(v).div(v.length) : total(v)
  }
  if (name === 'abs' && v.length === 1) return v[0].abs()
  if (name === 'sqrt' && v.length === 1 && v[0].gte(0)) return v[0].sqrt()
  if (name === 'pct_change' && v.length === 2 && !v[0].isZero())
    return add(v[1], v[0].negated()).times(100).div(v[0].abs())
  if (name === 'share' && v.length === 2 && !v[1].isZero())
    return v[0].times(100).div(v[1])
  throw new Error(functionError(name))
}

export function calculate(expression: string): string {
  const date = calculateDate(expression)
  if (date !== undefined) return date
  const value = new Parser(expression).parse()
  return `${expression} = ${formatNumber(value)}`
}
