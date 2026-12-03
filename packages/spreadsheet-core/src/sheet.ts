/**
 * A single sheet's sparse cell store.
 *
 * The store must stay proportional to *populated* cells (~40k on a real sheet),
 * never the address space (2.5M+). Two rules enforce that:
 *   - deleting the last content of a cell removes its key entirely, and
 *   - range iteration picks between probing the rectangle and walking the
 *     populated set, so `SUM(A:A)` never materializes a million slots.
 */

import { colOf, pack, rectArea, rectContains, rowOf } from './addr'
import type { Cell, CellKey, Rect, SheetId } from './types'

export interface CellHit {
  row: number
  col: number
  cell: Cell
}

/**
 * The read-only surface of a {@link Sheet}: cell lookup and range iteration
 * with no mutators. `Workbook.getSheet` hands this out so callers can read
 * cells and scan ranges without a path to mutate the engine's stored state.
 */
export interface ReadonlySheet {
  readonly id: SheetId
  readonly size: number
  get: (key: CellKey) => Cell | undefined
  getAt: (row: number, col: number) => Cell | undefined
  iterateRect: (rect: Rect) => IterableIterator<CellHit>
  hasCellInRect: (rect: Rect) => boolean
  keys: () => IterableIterator<CellKey>
}

export class Sheet implements ReadonlySheet {
  readonly id: SheetId

  private readonly cells = new Map<CellKey, Cell>()
  /** Secondary index: populated columns per row. Powers cheap range scans. */
  private readonly rowCols = new Map<number, Set<number>>()

  constructor(id: SheetId) {
    this.id = id
  }

  /** Count of populated cells. */
  get size(): number {
    return this.cells.size
  }

  get(key: CellKey): Cell | undefined {
    return this.cells.get(key)
  }

  getAt(row: number, col: number): Cell | undefined {
    return this.cells.get(pack(row, col))
  }

  /** Upsert a cell and keep the secondary index in sync. */
  set(key: CellKey, cell: Cell): void {
    if (!this.cells.has(key)) {
      const row = rowOf(key)
      let cols = this.rowCols.get(row)
      if (!cols) {
        cols = new Set()
        this.rowCols.set(row, cols)
      }
      cols.add(colOf(key))
    }
    this.cells.set(key, cell)
  }

  /** Remove a cell and prune the secondary index. Returns whether it existed. */
  delete(key: CellKey): boolean {
    if (!this.cells.delete(key)) return false
    const row = rowOf(key)
    const cols = this.rowCols.get(row)
    if (cols) {
      cols.delete(colOf(key))
      if (cols.size === 0) this.rowCols.delete(row)
    }
    return true
  }

  /**
   * Yield populated cells inside `rect`. Cost is proportional to the smaller of
   * (rectangle area) and (populated cells), so whole-column ranges are cheap.
   */
  *iterateRect(rect: Rect): IterableIterator<CellHit> {
    if (rectArea(rect) <= this.cells.size) {
      // Small rectangle: probe each address.
      for (let row = rect.r0; row <= rect.r1; row++) {
        for (let col = rect.c0; col <= rect.c1; col++) {
          const cell = this.cells.get(pack(row, col))
          if (cell) yield { row, col, cell }
        }
      }
    } else {
      // Large rectangle: walk the populated set and test membership.
      for (const [row, cols] of this.rowCols) {
        if (row < rect.r0 || row > rect.r1) continue
        for (const col of cols) {
          if (col < rect.c0 || col > rect.c1) continue
          yield { row, col, cell: this.cells.get(pack(row, col))! }
        }
      }
    }
  }

  /** Whether any populated cell falls inside `rect`. */
  hasCellInRect(rect: Rect): boolean {
    for (const { row, col } of this.iterateRect(rect)) {
      if (rectContains(rect, row, col)) return true
    }
    return false
  }

  /** All populated keys (order unspecified). */
  keys(): IterableIterator<CellKey> {
    return this.cells.keys()
  }
}
