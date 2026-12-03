/**
 * @deprecated The cell/range facades and the batched write helper now live in
 * `@tanstack/spreadsheet-core` — they are pure `ReadonlyAtom` views over a
 * workbook and belong beside it, so the React adapter can consume them without
 * depending on this package. Import them from `@tanstack/spreadsheet-core`
 * instead; this re-export will be removed in a future major.
 */
export {
  cellValueFacade,
  rangeFacade,
  writeCells,
} from '@tanstack/spreadsheet-core'
