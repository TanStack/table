/**
 * Shared type declarations for the spreadsheet core.
 *
 * Everything type-only lives here so modules never form circular *value*
 * imports (parser builds the AST nodes declared here; the store references
 * them via `Cell.ast`).
 */

// ---------------------------------------------------------------------------
// Addressing
// ---------------------------------------------------------------------------

/** Identifier for a sheet within a workbook. */
export type SheetId = string

/** Whether a listed sheet is a real (writable) sheet or a read-only virtual one. */
export type SheetKind = 'real' | 'virtual'

/** A sheet as it appears in {@link SheetId} listings, flagged by kind. */
export interface SheetInfo {
  id: SheetId
  kind: SheetKind
  readOnly: boolean
}

/**
 * Metadata recorded alongside a sheet about where its data came from — e.g. a
 * Tier-1 source sheet populated from an endpoint. Lives on the workbook, outside
 * the cell grid.
 */
export interface SheetProvenance {
  endpoint?: string
  /** ms since epoch. */
  fetchedAt?: number
  [key: string]: unknown
}

/**
 * A packed, **sheet-local** cell key: `row * 16384 + col`.
 *
 * Float64-safe up to Excel's limits (max key ≈ 2^34 ≪ 2^53). Packing and
 * unpacking live exclusively in `addr.ts` — never inline the arithmetic, and
 * never unpack with bitwise operators (that reintroduces the int32 overflow
 * bug this scheme exists to avoid).
 */
export type CellKey = number

/** A workbook-global cell address. Row/col are 0-based internally. */
export interface Ref {
  sheet: SheetId
  row: number
  col: number
}

/** An inclusive rectangle in 0-based internal coordinates. */
export interface Rect {
  r0: number
  c0: number
  r1: number
  c1: number
}

// ---------------------------------------------------------------------------
// Values & errors
// ---------------------------------------------------------------------------

export type ErrorCode =
  | '#DIV/0!'
  | '#VALUE!'
  | '#REF!'
  | '#NAME?'
  | '#N/A'
  | '#NUM!'
  | '#NULL!'
  | '#ERR!'
  | '#CIRCULAR'

/**
 * Errors are values, not a side channel — they propagate like any other.
 *
 * `detail` carries the human-readable reason behind the code when there is one
 * worth surfacing — a parser's `ParseError` message (`#ERR!`), a Code Mode
 * function's runtime throw (`#VALUE!`). It is advisory: two error values with
 * the same `code` are equal for propagation purposes, and most call sites never
 * set it. Agents and formula-bar UIs read it to explain *why* a cell failed.
 */
export interface ErrorValue {
  kind: 'error'
  code: ErrorCode
  detail?: string
}

/**
 * A result that has not arrived yet — the value of a cell whose formula calls an
 * async function (§3) with no cached result. Like {@link ErrorValue}, `pending`
 * is a first-class value, not an exception or `null`: it propagates through every
 * operator and aggregate (any dependent of a pending cell is pending) until the
 * scheduler resolves the underlying request and a normal sync recalc replaces it.
 */
export interface PendingValue {
  kind: 'pending'
}

/** The value a cell computes to. `null` represents an empty/blank result. */
export type CellValue =
  number | string | boolean | ErrorValue | PendingValue | null

/** Values that short-circuit evaluation: errors and not-yet-arrived results. */
export type BlockingValue = ErrorValue | PendingValue

// ---------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------

export type CellKind = 'literal' | 'formula'

export interface Cell {
  /** Exactly what the user typed, e.g. `"=SUM(A1:A10)"` or `"42"`. */
  input: string
  kind: CellKind
  /** Parsed once and cached; present only for formula cells. */
  ast?: Node
  /**
   * The `ParseError` message for a formula cell whose input failed to parse.
   * Present only when `kind === 'formula'` and `ast` is absent; it feeds the
   * cell's `#ERR!` value's `detail` so the reason stays reachable for agents.
   */
  parseError?: string
  /** The computed value. Derived — never stored in a patch. */
  value: CellValue
}

// ---------------------------------------------------------------------------
// Issues (shared by XLSX import and sheet verification)
// ---------------------------------------------------------------------------

/**
 * Machine-readable reason an {@link Issue} was raised. Shared across XLSX import
 * and the agent `verify` surface so both speak one language; extend as needed.
 */
export type IssueKind =
  | 'unsupported-formula' // a formula couldn't be imported; cached value kept
  | 'unknown-number-format' // a numFmt id we don't recognise
  | 'dropped-feature' // a workbook feature not carried across
  | 'sheet-name-collision' // duplicate/again-defined sheet name
  | 'check-failed' // a verification assertion failed

/**
 * One problem found while importing or verifying — a single shape so a customer
 * can highlight the affected cell. Cell-scoped issues carry a {@link Ref} (sheet
 * + A1-addressable); workbook-scoped issues omit it.
 */
export interface Issue {
  kind: IssueKind
  /** Human-readable explanation. */
  message: string
  /** The cell this concerns (sheet + row/col), when cell-scoped. */
  ref?: Ref
  /** The original content where relevant (e.g. the dropped formula text). */
  original?: string
}

// ---------------------------------------------------------------------------
// Patches & commits
// ---------------------------------------------------------------------------

/**
 * A single input-level change to one cell. Addressed by `{sheet, key}` and
 * carrying **input strings only** — `undefined` means the cell is absent.
 * Computed values are never patches (undo would replay stale results).
 */
export interface Patch {
  sheet: SheetId
  key: CellKey
  before: string | undefined
  after: string | undefined
}

export interface CommitResult {
  /** Patches actually applied (no-ops where `before === after` are dropped). */
  applied: Array<Patch>
  /**
   * Cells whose computed value may have changed, as full workbook-global
   * {@link Ref}s. Carries sheet identity — a single commit can recalculate cells
   * across several sheets, and a bare {@link CellKey} would flatten them.
   */
  recalculated: Array<Ref>
  /** Groups of cells forming dependency cycles detected during recalc. */
  cycles: Array<Array<Ref>>
}

// ---------------------------------------------------------------------------
// AST (produced by parser.ts in M2, consumed by eval.ts in M3)
// ---------------------------------------------------------------------------

export interface NumberLit {
  type: 'number'
  value: number
}
export interface StringLit {
  type: 'string'
  value: string
}
export interface BoolLit {
  type: 'bool'
  value: boolean
}
export interface ErrorLit {
  type: 'error'
  code: ErrorCode
}

/** A single-cell reference with per-axis absolute flags (`$A$1`). */
export interface RefNode {
  type: 'ref'
  col: number
  row: number
  colAbs: boolean
  rowAbs: boolean
  sheet?: SheetId
}

/**
 * A rectangular range. The two endpoints each carry their own `sheet`:
 * normally identical (`A1:B2`, `Sheet2!A1:B2`), but a **3D range** lets them
 * differ (`Jan!A1:Dec!A1`), naming the same block on every sheet from `start`
 * through `end` in workbook sheet order. Sheet order is therefore load-bearing
 * data; the evaluator and dependency graph iterate the span via the workbook's
 * sheet list, never by assuming `start.sheet === end.sheet`.
 */
export interface RangeNode {
  type: 'range'
  start: RefNode
  end: RefNode
}

/**
 * A defined-name reference (`=Tax`, `=Budget!Total`). The parser emits this for
 * any bare identifier that is not a function call, a boolean, or a whole
 * column/row range endpoint; it stays in the AST unresolved so that serialize
 * round-trips the name verbatim. Resolution against the workbook's name table
 * happens at evaluation and dependency-analysis time:
 *   - `sheet` set (`Budget!Total`) targets that sheet's sheet-scoped name,
 *     falling back to the workbook-scoped name;
 *   - `sheet` absent resolves against the owning formula's sheet first, then
 *     the workbook scope.
 * An unresolved name evaluates to `#NAME?` (like an unknown function).
 */
export interface NameNode {
  type: 'name'
  name: string
  sheet?: SheetId
}

export type UnaryOperator = '-' | '+' | '%'
export interface UnaryOp {
  type: 'unary'
  op: UnaryOperator
  operand: Node
}

export type BinaryOperator =
  '+' | '-' | '*' | '/' | '^' | '&' | '=' | '<>' | '<' | '<=' | '>' | '>='
export interface BinaryOp {
  type: 'binary'
  op: BinaryOperator
  left: Node
  right: Node
}

export interface FunctionCall {
  type: 'call'
  name: string
  args: Array<Node>
}

export type Node =
  | NumberLit
  | StringLit
  | BoolLit
  | ErrorLit
  | RefNode
  | RangeNode
  | NameNode
  | UnaryOp
  | BinaryOp
  | FunctionCall
