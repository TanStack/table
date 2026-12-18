/**
 * `@tanstack/react-spreadsheet/table` — the React hook for the v9 grid adapter.
 *
 * Kept in its own entry so the root `@tanstack/react-spreadsheet` hooks stay
 * pure workbook bindings and a consumer that only reads cells never pulls in
 * `@tanstack/spreadsheet-table`.
 */
export { useSpreadsheetTable } from './useSpreadsheetTable'
