/**
 * Turns a scenario's output into a short hash, so versions can be compared
 * without sending whole row models out of the page. Rows count as their id and
 * sub-rows. Numbers are rounded, because versions may add them up in a
 * different order.
 */
export function fingerprint(output: unknown) {
  let hash = 0
  const add = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0
    }
    hash = (Math.imul(hash, 31) + 1) | 0
  }
  const visit = (value: any): void => {
    if (Array.isArray(value)) {
      add('[')
      value.forEach(visit)
      add(']')
    } else if (value?.getValue && 'subRows' in value) {
      add(String(value.id))
      if (value.subRows?.length) visit(value.subRows)
    } else if (value && typeof value === 'object' && 'output' in value) {
      visit(value.output)
    } else if (typeof value === 'number') {
      add(String(Number(value.toFixed(4))))
    } else if (value instanceof Date) {
      add(value.toISOString())
    } else {
      add(String(value))
    }
  }
  visit(output)
  return hash
}
