import { canReadNodeEnv } from '../../canReadNodeEnv'
import { assignPrototypeAPIs } from '../../utils'
import {
  cell_getContext,
  cell_getValue,
  cell_renderValue,
} from './coreCellsFeature.utils'
import type { Cell } from '../../types/Cell'
import type { TableFeature } from '../../types/TableFeatures'

/**
 * Core feature that adds cell value, render, and context APIs.
 */
export const coreCellsFeature: TableFeature = {
  assignCellPrototype: (prototype, table) => {
    // Rendering calls these for every cell, so they skip the general wrapper
    prototype.getValue = function (this: Cell<any, any>) {
      return cell_getValue(this)
    }
    prototype.renderValue = function (this: Cell<any, any>) {
      return cell_renderValue(this)
    }

    if (canReadNodeEnv() && process.env.NODE_ENV === 'development') {
      // The general memo logs the timings of the debug options
      assignPrototypeAPIs('coreCellsFeature', prototype, table, {
        cell_getContext: { fn: cell_getContext, memoDeps: (cell) => [cell] },
      })
    } else {
      // A context never changes, so it needs no dependency check. The cell
      // keeps it behind a function, because a reactive proxy would wrap a plain
      // object, and `JSON.stringify` would follow it back to the cell.
      prototype.getContext = function (
        this: Cell<any, any> & {
          _memo_getContext?: () => ReturnType<typeof cell_getContext<any, any>>
        },
      ) {
        if (!this._memo_getContext) {
          const context = cell_getContext(this)
          this._memo_getContext = () => context
        }
        return this._memo_getContext()
      }
    }
  },
}
