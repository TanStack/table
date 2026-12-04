---
title: Formula Language Reference
---

The engine speaks an Excel-compatible formula language. Excel is the reference
spec: where this page and Excel disagree, that is a bug unless it appears under
[Documented non-goals](#documented-non-goals). A formula is any cell input that
begins with `=`; everything else is a literal (see [Value coercion](#value-coercion)).

## Operators and precedence

Binding power, tightest last. The ordering encodes Excel's quirks exactly — the
golden-file suite is what pins them.

| Group          | Operators                  | Notes                                                                         |
| -------------- | -------------------------- | ----------------------------------------------------------------------------- |
| Comparison     | `=` `<>` `<` `<=` `>` `>=` | Loosest. Numeric when both sides read as numbers, else case-insensitive text. |
| Concatenation  | `&`                        | Sits between arithmetic and comparison.                                       |
| Additive       | `+` `-`                    |                                                                               |
| Multiplicative | `*` `/`                    | `/` by zero → `#DIV/0!`.                                                      |
| Exponent       | `^`                        | **Left**-associative: `2^3^2 = 64`, not 512.                                  |
| Percent        | `%` (postfix)              | Tighter than `^`: `50%` = 0.5.                                                |
| Unary          | `-` `+` (prefix)           | **Tighter than `^`**: `-2^2 = 4`, not −4.                                     |
| Range          | `:`                        | Tightest. Builds a range from two endpoints.                                  |

Parentheses override precedence as usual. These are the two quirks most engines
get wrong, and both are deliberate here: unary minus binds tighter than `^`, and
`^` is left-associative.

## References and ranges

- **Cell** — `A1`, `$A$1`, `B$2`. A `$` anchors that axis against fill/paste
  translation.
- **Range** — `A1:B10`. Whole column `A:A`, whole row `1:1`.
- **Cross-sheet** — `Sheet2!A1`, `'My Sheet'!A1:B2` (quote a sheet name that is
  not a bare identifier). A single sheet qualifier distributes across a range:
  both endpoints of `Sheet2!A1:B2` live on `Sheet2`.
- **3D range** — `Jan!A1:Dec!A1` names the same block on **every sheet from
  `Jan` through `Dec` inclusive, in workbook sheet order**. Sheet order is
  load-bearing data: the dependency graph and aggregates iterate the span, so
  moving or reordering sheets changes the result, and a cell changing on any
  sheet in the span recalculates the formula. Serialization round-trips both
  endpoint sheets.

## Defined names

A name binds to a range, a constant, or a formula, and is a first-class
precedent: a formula that reads a name recalculates when the name's target
changes, and serialization round-trips the name verbatim (never its expansion).

```ts
wb.defineName('Rate', '0.2') // a constant
wb.defineName('Prices', 'Sheet1!B2:B50') // a range
wb.defineName('Tax', '=Subtotal*Rate') // a formula
wb.defineName('Local', 'A1', { scope: 's1' }) // sheet-scoped

wb.listNames() // discover — the agent-facing catalog surface
wb.getName('Rate') // { name, scope?, definition }
wb.removeName('Rate') // dependents re-evaluate (to #NAME? if now undefined)
```

- **Scope** — a name is workbook-scoped by default, or sheet-scoped via
  `{ scope }`. A bare reference (`=Rate`) resolves against the owning sheet's
  scope first, then the workbook; a qualified reference (`=Budget!Total`)
  targets that sheet's scope, then the workbook.
- **Rules (enforced; violations throw with a message)** — a name may not
  collide with a cell reference (`A1`), a sheet name, or a function name; must
  be a valid identifier (letter/underscore first); may not be `TRUE`/`FALSE`;
  and may not be cyclic.
- An **undefined** name evaluates to `#NAME?`, exactly like an unknown function.

## Value coercion

Literal cell input is coerced on entry (no `=`):

| Input              | Becomes                                                                   |
| ------------------ | ------------------------------------------------------------------------- |
| `` (empty)         | `null` (blank — a value state, not an error)                              |
| `TRUE` / `FALSE`   | boolean                                                                   |
| `2020-01-01`       | a **date serial** (Excel epoch 1899-12-30); an impossible date stays text |
| `42`, `1.5`, `2e3` | number                                                                    |
| `'123`             | the text `123` (leading apostrophe forces text)                           |
| anything else      | text                                                                      |

Inside formulas, coercion is contextual and errors/`pending` propagate through
every operator:

- **To number** — booleans are 1/0, blank is 0, numeric text parses, other text
  → `#VALUE!`.
- **To text** — numbers stringify, booleans are `TRUE`/`FALSE`, blank is `""`.
- **To boolean** — numbers are nonzero, `"TRUE"`/`"FALSE"` parse, blank/`""` is
  false, other text → `#VALUE!`.

Dates are serial numbers; display formatting is the adapter/format layer's job
(`setFormat`, `TEXT`).

## Criteria and wildcards

`SUMIF`, `COUNTIF`, and the `*IFS` family take criteria like `">10"`, `"<>0"`,
`"Gadgets"`. On `=`/`<>` text matches, Excel wildcards apply:

- `*` — any run of characters (`"Gadget*"` matches `Gadgetry`)
- `?` — any single character (`"?adget"` matches `Gadget`)
- `~` — escapes a literal `*`, `?`, or `~` (`"a~*b"` matches only `a*b`)

## Error codes

Errors are values. Distinct failure kinds get distinct codes (no `#N/A`
costumes); an error value may carry a human-readable `detail`.

| Code        | Meaning                                                             |
| ----------- | ------------------------------------------------------------------- |
| `#DIV/0!`   | Division by zero.                                                   |
| `#VALUE!`   | A value could not be coerced to the type an operation needs.        |
| `#REF!`     | A reference points off-sheet (e.g. translated out of bounds).       |
| `#NAME?`    | Unknown function or undefined name.                                 |
| `#N/A`      | A lookup found no match.                                            |
| `#NUM!`     | A numeric result is not finite/representable.                       |
| `#NULL!`    | (reserved)                                                          |
| `#ERR!`     | A formula failed to **parse**. `detail` carries the parser message. |
| `#CIRCULAR` | The cell participates in a dependency cycle.                        |

## Built-in functions

46 built-ins, registered into every workbook. Each row is generated from the
same descriptor that drives validation and the agent catalog
(`workbook.functionCatalog()`); `…` in the arity column means variadic.

| Signature                                              | Args | Returns | Description                                                                        |
| ------------------------------------------------------ | ---- | ------- | ---------------------------------------------------------------------------------- |
| `ABS(number)`                                          | 1–1  | number  | Absolute value of a number.                                                        |
| `AGGREGATE(functionCode, options, range1)`             | 3–…  | number  | Aggregate with options to ignore hidden rows and/or errors.                        |
| `AND(logical1)`                                        | 1–…  | boolean | TRUE if every argument is TRUE.                                                    |
| `AVERAGE(number1, number2?)`                           | 1–…  | number  | Arithmetic mean of the numeric values.                                             |
| `AVERAGEIF(range, criterion, averageRange?)`           | 2–3  | number  | Average the cells that meet a single criterion.                                    |
| `AVERAGEIFS(averageRange, criteriaRange1, criterion1)` | 3–…  | number  | Average the cells that meet multiple criteria.                                     |
| `CONCAT(text1)`                                        | 1–…  | string  | Join text values into one string.                                                  |
| `CONCATENATE(text1)`                                   | 1–…  | string  | Join text values into one string (legacy alias of CONCAT).                         |
| `COUNT(number1, number2?)`                             | 1–…  | number  | Count of numeric values.                                                           |
| `COUNTA(number1, number2?)`                            | 1–…  | number  | Count of non-blank values.                                                         |
| `COUNTIF(range, criterion)`                            | 2–2  | number  | Count the cells that meet a single criterion.                                      |
| `COUNTIFS(criteriaRange1, criterion1)`                 | 2–…  | number  | Count the cells that meet multiple criteria.                                       |
| `DATE(year, month, day)`                               | 3–3  | date    | Date serial from year, month, and day (overflow rolls over).                       |
| `DAY(date)`                                            | 1–1  | number  | Day of the month (1–31) of a date serial.                                          |
| `IF(condition, ifTrue, ifFalse?)`                      | 2–3  | any     | Return one value if a condition is true, another if false.                         |
| `IFERROR(value, fallback)`                             | 2–2  | any     | Return a fallback value when the first argument is an error.                       |
| `IFPENDING(value, fallback)`                           | 2–2  | any     | Return a fallback while an async value is still pending.                           |
| `INDEX(range, row, column?)`                           | 2–3  | any     | Value at a given row/column position within a range.                               |
| `ISRESOLVED(value)`                                    | 1–1  | boolean | TRUE once an async value has arrived (not pending).                                |
| `LEFT(text, count?)`                                   | 1–2  | string  | Leftmost characters of a text string.                                              |
| `LEN(text)`                                            | 1–1  | number  | Number of characters in a text string.                                             |
| `LOWER(text)`                                          | 1–1  | string  | Convert text to lower case.                                                        |
| `MATCH(key, range, matchType?)`                        | 2–3  | number  | Position of a value within a one-row or one-column range.                          |
| `MAX(number1, number2?)`                               | 1–…  | number  | Largest numeric value.                                                             |
| `MAXIFS(maxRange, criteriaRange1, criterion1)`         | 3–…  | number  | Largest value among cells that meet multiple criteria.                             |
| `MID(text, start, count)`                              | 3–3  | string  | Characters from the middle of a text string.                                       |
| `MIN(number1, number2?)`                               | 1–…  | number  | Smallest numeric value.                                                            |
| `MINIFS(minRange, criteriaRange1, criterion1)`         | 3–…  | number  | Smallest value among cells that meet multiple criteria.                            |
| `MONTH(date)`                                          | 1–1  | number  | Month (1–12) of a date serial.                                                     |
| `NOT(logical)`                                         | 1–1  | boolean | Reverse the logical value of its argument.                                         |
| `NOW()`                                                | 0–0  | date    | Current date and time as a serial number (volatile).                               |
| `OR(logical1)`                                         | 1–…  | boolean | TRUE if any argument is TRUE.                                                      |
| `RIGHT(text, count?)`                                  | 1–2  | string  | Rightmost characters of a text string.                                             |
| `ROUND(number, digits)`                                | 2–2  | number  | Round a number to a given number of digits.                                        |
| `ROUNDDOWN(number, digits)`                            | 2–2  | number  | Round a number toward zero to a given number of digits.                            |
| `ROUNDUP(number, digits)`                              | 2–2  | number  | Round a number away from zero to a given number of digits.                         |
| `SUBTOTAL(functionCode, range1)`                       | 2–…  | number  | Aggregate (SUM/AVERAGE/…) honouring row visibility.                                |
| `SUM(number1, number2?)`                               | 1–…  | number  | Add all numbers in the arguments or ranges.                                        |
| `SUMIF(range, criterion, sumRange?)`                   | 2–3  | number  | Sum the cells that meet a single criterion.                                        |
| `SUMIFS(sumRange, criteriaRange1, criterion1)`         | 3–…  | number  | Sum the cells that meet multiple criteria.                                         |
| `TEXT(value, formatCode)`                              | 2–2  | string  | Format a value as text using a number-format code.                                 |
| `TODAY()`                                              | 0–0  | date    | Today's date as a serial number (volatile).                                        |
| `TRIM(text)`                                           | 1–1  | string  | Remove extra whitespace from text.                                                 |
| `UPPER(text)`                                          | 1–1  | string  | Convert text to upper case.                                                        |
| `VLOOKUP(key, range, colIndex, approximate?)`          | 3–4  | any     | Look up a value in the first column of a range and return a value in the same row. |
| `YEAR(date)`                                           | 1–1  | number  | Year of a date serial.                                                             |

Custom and async functions register into the same catalog — see the
[Workbook API](./workbook-api.md).

## Documented non-goals

Deliberate divergences from Excel, recorded so they are not mistaken for bugs:

- **Spill / dynamic arrays** — a formula returns one scalar; array spilling is
  not modelled.
- **Space intersection operator** — whitespace is insignificant; the implicit
  range-intersection operator is not supported.
- **Array constants** — `{1,2;3,4}` literals are not parsed.
- **R1C1 notation** — addressing is A1-only.
- **External-workbook references** — `[Book.xlsx]Sheet!A1` is not supported.
- **`LAMBDA` and `LET`** — user-defined inline functions/bindings are not
  parsed; use [defined names](#defined-names) and workbook-defined functions.
- **STDEV/VAR in SUBTOTAL/AGGREGATE** — function codes outside the
  SUM/AVERAGE/COUNT/MIN/MAX/PRODUCT set return `#VALUE!`.
