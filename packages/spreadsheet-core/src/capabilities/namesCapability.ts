/**
 * The names capability: workbook- and sheet-scoped defined names bound to
 * ranges, constants, or formulas. Opt-in; `new Workbook()` includes it by
 * default.
 *
 * The kernel owns the `names` map and the read-side `lookupName` (dependency
 * analysis resolves names, so resolution must live in the kernel). This
 * capability contributes the public define/remove/get/list surface plus the
 * write-side helpers (cycle detection and call-site recalc), reaching
 * `updateDeps`/`commit`/`lookupName` through {@link WorkbookInternal}.
 */

import { decodeNode, nodeId } from '../deps'
import { ParseError, parse, refsOf } from '../parser'
import { parseA1 } from '../addr'
import { nameTableKey } from '../kernel'
import type { WorkbookCapability, WorkbookInternal } from '../capability'
import type { DefinedName, DefinedNameInfo } from '../kernel'
import type { NodeId } from '../deps'
import type { Node, SheetId } from '../types'

declare module '../capability' {
  interface WorkbookPlugins {
    namesCapability: WorkbookCapability
  }
  interface Workbook_FeatureMap {
    namesCapability: Workbook_Names
  }
}

const NAME_SYNTAX = /^[A-Za-z_][A-Za-z0-9_.]*$/

/** The method surface the names capability contributes to a `Workbook`. */
export interface Workbook_Names {
  /**
   * Define (or redefine) a name bound to a range, constant, or formula. The
   * `definition` is formula text (`'A1:A10'`, `'0.21'`, `'=B1*Rate'`), parsed
   * against `opts.scope` — a sheet-scoped name — or the first sheet for a
   * workbook-scoped name. A name may not collide with a cell reference, a sheet
   * name, or a function name, and may not be cyclic; violations throw with a
   * message. Formulas that reference the name re-evaluate, so a redefinition
   * ripples correctly.
   */
  defineName: (
    name: string,
    definition: string,
    opts?: { scope?: SheetId },
  ) => void
  /** Remove a defined name; formulas that referenced it re-evaluate (to `#NAME?`). */
  removeName: (name: string, opts?: { scope?: SheetId }) => boolean
  /** A defined name's record, resolved against scope fallback, or `undefined`. */
  getName: (
    name: string,
    opts?: { sheet?: SheetId; scope?: SheetId },
  ) => DefinedNameInfo | undefined
  /** Every defined name (workbook- and sheet-scoped) — the agent catalog surface. */
  listNames: () => Array<DefinedNameInfo>
}

export const namesCapability: WorkbookCapability = {
  construct(internal: WorkbookInternal): void {
    const api = internal as unknown as WorkbookInternal & Workbook_Names

    /** Reject a definition whose name-resolution graph would reach itself. */
    const assertNoNameCycle = (
      name: string,
      scope: SheetId | undefined,
      ast: Node,
    ): void => {
      const targetKey = nameTableKey(scope, name.toUpperCase())
      const seen = new Set<string>([targetKey])
      const walk = (node: Node, ownerSheet: SheetId | undefined): void => {
        for (const ref of refsOf(node)) {
          if (ref.kind !== 'name') continue
          const rec = internal.lookupName(
            ref.name.name,
            ownerSheet,
            ref.name.sheet,
          )
          if (!rec) continue
          const k = nameTableKey(rec.scope, rec.name.toUpperCase())
          if (k === targetKey) {
            throw new Error(`defined name '${name}' is cyclic`)
          }
          if (seen.has(k)) continue
          seen.add(k)
          walk(rec.ast, rec.scope)
        }
      }
      walk(ast, scope)
    }

    /** Nodes of every formula whose AST references the name `upperName`. */
    const nameSitesOf = (upperName: string): Array<NodeId> => {
      const out: Array<NodeId> = []
      const uses = (node: Node): boolean => {
        switch (node.type) {
          case 'name':
            return node.name.toUpperCase() === upperName
          case 'call':
            return node.args.some(uses)
          case 'unary':
            return uses(node.operand)
          case 'binary':
            return uses(node.left) || uses(node.right)
          default:
            return false
        }
      }
      for (const [sheetId, sheet] of internal.sheetMap) {
        for (const key of sheet.keys()) {
          const cell = sheet.get(key)
          if (cell?.ast && uses(cell.ast)) out.push(nodeId(sheetId, key))
        }
      }
      return out
    }

    /** Reparse + recalc every formula that references `upperName`. */
    const recalcNameSites = (upperName: string): void => {
      const sites = nameSitesOf(upperName)
      if (sites.length === 0) return
      for (const node of sites) {
        const { sheet, key } = decodeNode(node)
        internal.updateDeps(sheet, key)
      }
      internal.commit(sites, [])
    }

    api.defineName = function defineName(
      name: string,
      definition: string,
      opts: { scope?: SheetId } = {},
    ): void {
      if (!NAME_SYNTAX.test(name)) {
        throw new Error(
          `invalid defined name '${name}': must start with a letter or underscore ` +
            `and contain only letters, digits, '.', or '_'`,
        )
      }
      const upper = name.toUpperCase()
      if (upper === 'TRUE' || upper === 'FALSE') {
        throw new Error(
          `'${name}' is a boolean literal and cannot be a defined name`,
        )
      }
      if (parseA1(name)) {
        throw new Error(`defined name '${name}' collides with a cell reference`)
      }
      if (internal.sheetMap.has(name) || internal.hasVirtualSheet(name)) {
        throw new Error(`defined name '${name}' collides with a sheet name`)
      }
      if (internal.functions.has(name)) {
        throw new Error(`defined name '${name}' collides with a function name`)
      }

      const parseSheet = opts.scope ?? internal.sheetOrder()[0]
      let ast: Node
      try {
        ast = parse(definition, { defaultSheet: parseSheet })
      } catch (e) {
        const msg = e instanceof ParseError ? e.message : String(e)
        throw new Error(`invalid definition for name '${name}': ${msg}`)
      }

      // Insert the record first so the cycle check can resolve the name through
      // itself (catching both self-reference and mutual cycles); roll back if
      // the definition turns out to be cyclic, leaving any prior binding intact.
      const tableKey = nameTableKey(opts.scope, upper)
      const prior = internal.names.get(tableKey)
      const rec: DefinedName = { name, scope: opts.scope, definition, ast }
      internal.names.set(tableKey, rec)
      try {
        assertNoNameCycle(name, opts.scope, ast)
      } catch (e) {
        if (prior) internal.names.set(tableKey, prior)
        else internal.names.delete(tableKey)
        throw e
      }
      recalcNameSites(upper)
    }

    api.removeName = function removeName(
      name: string,
      opts: { scope?: SheetId } = {},
    ): boolean {
      const removed = internal.names.delete(
        nameTableKey(opts.scope, name.toUpperCase()),
      )
      if (removed) recalcNameSites(name.toUpperCase())
      return removed
    }

    api.getName = function getName(
      name: string,
      opts: { sheet?: SheetId; scope?: SheetId } = {},
    ): DefinedNameInfo | undefined {
      const rec = internal.lookupName(name, opts.sheet, opts.scope)
      return (
        rec && { name: rec.name, scope: rec.scope, definition: rec.definition }
      )
    }

    api.listNames = function listNames(): Array<DefinedNameInfo> {
      return [...internal.names.values()].map((r) => ({
        name: r.name,
        scope: r.scope,
        definition: r.definition,
      }))
    }
  },
}
