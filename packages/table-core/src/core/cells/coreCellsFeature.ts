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
    prototype.getValue = function (this: Cell<any, any>) {
      return cell_getValue(this)
    }
    prototype.renderValue = function (this: Cell<any, any>) {
      return cell_renderValue(this)
    }

    if (process.env.NODE_ENV === 'development') {
      // Preserve the table's debug timings.
      assignPrototypeAPIs('coreCellsFeature', prototype, table, {
        cell_getContext: { fn: cell_getContext, memoDeps: (cell) => [cell] },
      })
    } else {
      // The cell is the only dependency. A function keeps reactive proxies
      // from wrapping the context and keeps the cycle out of JSON.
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
