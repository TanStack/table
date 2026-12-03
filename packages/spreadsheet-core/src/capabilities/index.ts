/**
 * The built-in workbook capabilities, as a tree-shakeable subpath entry. A lean
 * consumer imports only the capabilities they register through
 * `constructWorkbook`, so unused capabilities (and their transitive deps) drop
 * from the bundle. None of these modules statically import `./functions`.
 */

export { asyncCapability } from './asyncCapability'
export type { Workbook_Async } from './asyncCapability'
export { clipboardCapability } from './clipboardCapability'
export type { Workbook_Clipboard } from './clipboardCapability'
export { fillCapability } from './fillCapability'
export type { Workbook_Fill } from './fillCapability'
export { formatsCapability } from './formatsCapability'
export type { Workbook_Formats } from './formatsCapability'
export { mergesCapability } from './mergesCapability'
export type { Workbook_Merges } from './mergesCapability'
export { namesCapability } from './namesCapability'
export type { Workbook_Names } from './namesCapability'
export { provenanceCapability } from './provenanceCapability'
export type { Workbook_Provenance } from './provenanceCapability'
