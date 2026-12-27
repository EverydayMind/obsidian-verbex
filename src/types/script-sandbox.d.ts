// Made by scripts/script-sandbox-plugin.mjs while main.js is built.
declare module 'script-sandbox:prelude' {
  /** The functions that scripts find, as the text that the engine evaluates. */
  const code: string
  export default code
}
declare module 'script-sandbox:worker' {
  /** The worker with the engine, as text. */
  const code: string
  export default code
}
declare module 'script-sandbox:wasm' {
  /** The bytes of the engine in base64. */
  const base64: string
  export default base64
}
