// Native browser modules have no Node globals or build-time replacements.
export function isDev() {
  return (
    typeof process !== 'undefined' && process.env.NODE_ENV === 'development'
  )
}
