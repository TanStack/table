// Keep the NODE_ENV comparison at each call site so production builds can
// drop the whole development branch. Some bundlers only replace this token.
function hasInlinedNodeEnv() {
  try {
    return typeof process.env.NODE_ENV === 'string'
  } catch {
    // Native browser modules have neither a replacement nor a process global.
    return false
  }
}

const inlined =
  typeof process === 'undefined' && /* @__PURE__ */ hasInlinedNodeEnv()

export function canReadNodeEnv() {
  return inlined || typeof process !== 'undefined'
}
