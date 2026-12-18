import { describe, expect, it } from 'vitest'
import { MAX_COLS, MAX_ROWS } from '../src/addr'
import { ParseError, parse, refsOf } from '../src/parser'
import type { BinaryOp, Node, RangeNode, RefNode, UnaryOp } from '../src/types'

describe('literals', () => {
  it('parses numbers', () => {
    expect(parse('42')).toEqual({ type: 'number', value: 42 })
    expect(parse('=.5')).toEqual({ type: 'number', value: 0.5 })
    expect(parse('=2.5e-3')).toEqual({ type: 'number', value: 0.0025 })
  })

  it('parses strings with escaped quotes', () => {
    expect(parse('="a""b"')).toEqual({ type: 'string', value: 'a"b' })
  })

  it('parses booleans (case-insensitive)', () => {
    expect(parse('=true')).toEqual({ type: 'bool', value: true })
    expect(parse('=FALSE')).toEqual({ type: 'bool', value: false })
  })

  it('parses error literals (before treating / as division)', () => {
    expect(parse('=#DIV/0!')).toEqual({ type: 'error', code: '#DIV/0!' })
    expect(parse('=#N/A')).toEqual({ type: 'error', code: '#N/A' })
    expect(parse('=#NAME?')).toEqual({ type: 'error', code: '#NAME?' })
  })
})

describe('references', () => {
  it('parses cell refs with absolute flags', () => {
    expect(parse('=A1')).toMatchObject({
      type: 'ref',
      col: 0,
      row: 0,
      colAbs: false,
      rowAbs: false,
    })
    expect(parse('=$B$2')).toMatchObject({
      type: 'ref',
      col: 1,
      row: 1,
      colAbs: true,
      rowAbs: true,
    })
  })

  it('parses ranges', () => {
    const r = parse('=A1:B10') as RangeNode
    expect(r.type).toBe('range')
    expect(r.start).toMatchObject({ col: 0, row: 0 })
    expect(r.end).toMatchObject({ col: 1, row: 9 })
  })

  it('parses whole-column and whole-row ranges', () => {
    const col = parse('=A:A') as RangeNode
    expect(col.start).toMatchObject({ col: 0, row: 0 })
    expect(col.end).toMatchObject({ col: 0, row: MAX_ROWS - 1 })

    const row = parse('=1:1') as RangeNode
    expect(row.start).toMatchObject({ col: 0, row: 0 })
    expect(row.end).toMatchObject({ col: MAX_COLS - 1, row: 0 })
  })

  it('parses cross-sheet refs, distributing the sheet across a range', () => {
    expect(parse('=Sheet2!A1')).toMatchObject({
      type: 'ref',
      sheet: 'Sheet2',
      col: 0,
      row: 0,
    })
    const q = parse("='My Sheet'!A1:B2") as RangeNode
    expect(q.start.sheet).toBe('My Sheet')
    expect(q.end.sheet).toBe('My Sheet')
  })

  it('resolves bare refs against defaultSheet', () => {
    expect(parse('=A1', { defaultSheet: 's1' })).toMatchObject({ sheet: 's1' })
  })
})

describe('operator precedence (the Excel quirks)', () => {
  const bin = (n: Node) => n as BinaryOp
  const un = (n: Node) => n as UnaryOp

  it('unary minus binds tighter than ^  (-2^2 = (-2)^2)', () => {
    const n = bin(parse('=-2^2'))
    expect(n.type).toBe('binary')
    expect(n.op).toBe('^')
    expect(n.left).toMatchObject({ type: 'unary', op: '-' })
    expect((n.left as UnaryOp).operand).toMatchObject({
      type: 'number',
      value: 2,
    })
  })

  it('^ is left-associative  (2^3^2 = (2^3)^2)', () => {
    const n = bin(parse('=2^3^2'))
    expect(n.op).toBe('^')
    expect(n.left).toMatchObject({ type: 'binary', op: '^' })
    expect(n.right).toMatchObject({ type: 'number', value: 2 })
  })

  it('% is postfix', () => {
    const n = un(parse('=50%'))
    expect(n).toMatchObject({ type: 'unary', op: '%' })
    expect(n.operand).toMatchObject({ type: 'number', value: 50 })
  })

  it('& sits between arithmetic and comparison  (1&2=3 -> (1&2)=3)', () => {
    const n = bin(parse('=1&2=3'))
    expect(n.op).toBe('=')
    expect(n.left).toMatchObject({ type: 'binary', op: '&' })
  })

  it('* binds tighter than +', () => {
    const n = bin(parse('=1+2*3'))
    expect(n.op).toBe('+')
    expect(n.right).toMatchObject({ type: 'binary', op: '*' })
  })

  it('parentheses override precedence', () => {
    const n = bin(parse('=(1+2)*3'))
    expect(n.op).toBe('*')
    expect(n.left).toMatchObject({ type: 'binary', op: '+' })
  })
})

describe('function calls', () => {
  it('parses calls with args, ranges, and nesting', () => {
    const n = parse('=SUM(A1:A10, 5, IF(B1>0, 1, 2))')
    expect(n).toMatchObject({ type: 'call', name: 'SUM' })
    const args = (n as { args: Array<Node> }).args
    expect(args).toHaveLength(3)
    expect(args[0]).toMatchObject({ type: 'range' })
    expect(args[2]).toMatchObject({ type: 'call', name: 'IF' })
  })

  it('parses zero-arg calls and uppercases the name', () => {
    expect(parse('=today()')).toEqual({ type: 'call', name: 'TODAY', args: [] })
  })

  it('does not mistake LOG10( for a cell reference', () => {
    expect(parse('=LOG10(100)')).toMatchObject({ type: 'call', name: 'LOG10' })
  })
})

describe('errors', () => {
  it('throws ParseError on malformed input', () => {
    expect(() => parse('=1 +')).toThrow(ParseError)
    expect(() => parse('=SUM(')).toThrow(ParseError)
    expect(() => parse('=(1+2')).toThrow(ParseError)
    expect(() => parse('=@A1')).toThrow(ParseError)
  })

  it('parses a bare identifier as a defined-name reference', () => {
    // Defined names are first-class: the parser emits a NameNode and resolution
    // happens against the workbook name table at eval time (undefined -> #NAME?).
    expect(parse('=SomeName')).toEqual({ type: 'name', name: 'SomeName' })
    expect(parse('=Budget!Total')).toEqual({
      type: 'name',
      name: 'Total',
      sheet: 'Budget',
    })
  })
})

describe('refsOf', () => {
  it('extracts every cell and range a formula reads', () => {
    const refs = refsOf(parse('=A1 + SUM(B1:B10) * C1'))
    const cells = refs
      .filter((r) => r.kind === 'cell')
      .map((r) => (r as { ref: RefNode }).ref)
    const ranges = refs.filter((r) => r.kind === 'range')
    expect(cells).toHaveLength(2) // A1, C1
    expect(ranges).toHaveLength(1) // B1:B10
  })
})
