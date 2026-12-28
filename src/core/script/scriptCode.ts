import { type Node, parse } from 'acorn'

import { SCRIPT_NAMES } from './protocol'
import { numberCell } from './tables'

type Tree = Node & Record<string, unknown>

const FUNCTIONS =
  /^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/
const BLOCKS = /^(?:BlockStatement|SwitchStatement|For\w*Statement)$/
const given: ReadonlySet<string> = new Set(SCRIPT_NAMES)
/** Those that have functions of their own: stats.mean(list). */
const HOLDERS = /^(?:stats|Decimal)$/

const isTree = (value: unknown): value is Tree =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Partial<Node>).type === 'string'
const below = (node: Tree) =>
  Object.values(node)
    .flatMap((value) => (Array.isArray(value) ? (value as unknown[]) : [value]))
    .filter(isTree)
const isFunction = (node: unknown) => isTree(node) && FUNCTIONS.test(node.type)
/** The name of a given function, when the node is just that name. */
const givenName = (node: unknown): string | undefined => {
  const name =
    isTree(node) && node.type === 'Identifier' ? node.name : undefined
  return typeof name === 'string' && given.has(name) ? name : undefined
}
/** The given names that a pattern such as { sum, n: [avg] } takes. */
const namesIn = (node: unknown): string[] => {
  if (!isTree(node)) return []
  const name = givenName(node)
  if (name) return [name]
  // Of `sum = 0` the left side, of `n: sum` the right one.
  const { type, left, value } = node
  if (type === 'AssignmentPattern') return namesIn(left)
  if (type === 'Property') return namesIn(value)
  return /^(?:\w+Pattern|RestElement)$/.test(type)
    ? below(node).flatMap(namesIn)
    : []
}
/** Text that parseCsv would read as a number: 9, -0.5 and 1,234, but not 09. */
const isNumberText = (node: unknown): node is Tree & { value: string } =>
  isTree(node) &&
  node.type === 'Literal' &&
  typeof node.value === 'string' &&
  node.value.length <= 20 &&
  numberCell(node.value) !== null

export type FittedCode = {
  code: string
  /** Calls of a given function where the script has a value of the same name. */
  hidden: { name: string; line: number }[]
}

/**
 * Two habits of models that end in an error or, worse, in a wrong value without
 * a word. Everything else is left to the script, and lines stay where they are.
 *
 * - `const sum = sum(list)` always fails, because the new name already hides
 *   the function. Such a call goes to the function.
 * - parseCsv gives numbers as numbers, so `row.Q1 === "1"` is never true and
 *   `!== "9"` always. __asText gives such a number as the text it is compared
 *   with, if it is the same number, and leaves every other value as it is.
 */
export function fitCode(source: string): FittedCode {
  try {
    return fit(source)
  } catch {
    // Wrong syntax, or nested beyond measure: the engine says so itself.
    return { code: source, hidden: [] }
  }
}

function fit(source: string): FittedCode {
  type Value = {
    name: string
    start: number
    end: number
    /** Its first value comes from the function of the same name. */
    itself?: true
  }
  const inserts: {
    at: number
    order: number
    text: string
    /** The variable whose first value this is, and whether by a plain call. */
    of?: Value
    call?: boolean
  }[] = []
  const functions = new Set<string>()
  const values: Value[] = []
  const calls: { name: string; start: number; line: number }[] = []

  /** What a function or a class holds is not worked out now. */
  const now = <T>(node: Tree, early: T) =>
    isFunction(node) || node.type.startsWith('Class') ? undefined : early
  /** `early`: the variable whose first value is being worked out right now. */
  function walk(node: Tree, block: Tree, early?: Value): void {
    const order = inserts.length + 1
    if (isFunction(node) || node.type.startsWith('Class')) {
      const { start, end } = node
      for (const name of namesIn(node.id)) functions.add(name)
      for (const name of ((node.params as Tree[]) ?? []).flatMap(namesIn))
        values.push({ name, start, end })
    }
    if (node.type === 'AssignmentExpression' && isFunction(node.right)) {
      const name = givenName(node.left)
      if (name) functions.add(name)
    }
    const user =
      node.type === 'CallExpression'
        ? node.callee
        : node.type === 'MemberExpression'
          ? node.object
          : undefined
    const used = givenName(user)
    if (used) {
      const { start } = user as Tree
      const call = node.type === 'CallExpression'
      if (used === early?.name) {
        early.itself = true
        const text = 'globalThis.'
        inserts.push({ at: start, order, text, of: early, call })
      } else if (call || HOLDERS.test(used))
        calls.push({ name: used, start, line: node.loc?.start.line ?? 0 })
    }
    if (node.operator === '===' || node.operator === '!==') {
      const { left, right } = node
      const text = [left, right].find(isNumberText)
      const other = (text === left ? right : left) as Tree
      if (text && other.type !== 'Literal') {
        // Two brackets: (a, b) === "1" must not become two arguments.
        const { value } = text
        inserts.push({ at: other.start, order, text: ' __asText((' })
        inserts.push({
          at: other.end,
          order: -order,
          text: `), ${String(numberCell(value))}, ${JSON.stringify(value)})`,
        })
      }
    }
    const inner = isFunction(node) || BLOCKS.test(node.type) ? node : block
    if (node.type === 'VariableDeclaration')
      for (const { id, init } of node.declarations as Tree[]) {
        const name = givenName(id)
        const { start, end } = node.kind === 'var' ? program : block
        const taken = namesIn(id).map((name) => ({ name, start, end }))
        if (name && isFunction(init)) functions.add(name)
        else values.push(...taken)
        // A var may have had a value before.
        const first = name && node.kind !== 'var' ? taken[0] : undefined
        for (const part of [id, init])
          if (isTree(part)) walk(part, inner, now(part, first))
      }
    else for (const child of below(node)) walk(child, inner, now(child, early))
  }
  const program = parse(source, {
    ecmaVersion: 'latest',
    locations: true,
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
  }) as unknown as Tree
  walk(program, program)

  const around = (name: string, at: number) =>
    values.filter(
      (value) => value.name === name && value.start <= at && at < value.end,
    )
  /** A function or a value of the script may be meant, and not the given one. */
  const other = (of: Value, at: number, call?: boolean) =>
    functions.has(of.name) ||
    around(of.name, at).some((value) => value !== of && !(call && value.itself))
  let code = ''
  let from = 0
  for (const { at, text, of, call } of inserts.sort(
    (a, b) => a.at - b.at || a.order - b.order,
  )) {
    if (of && other(of, at, call)) continue
    code += source.slice(from, at) + text
    from = at
  }
  return {
    code: code + source.slice(from),
    hidden: calls
      .filter(
        ({ name, start }) =>
          !functions.has(name) && around(name, start).length > 0,
      )
      .map(({ name, line }) => ({ name, line })),
  }
}
