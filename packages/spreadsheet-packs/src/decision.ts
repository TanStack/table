/**
 * Decision-model pack (Extension Spec §4.1) — a "System One" classifier that
 * returns typed, calibrated decisions (a choice + a confidence), not free text.
 * All functions are `kind: 'async'`: the descriptors carry no logic, and the
 * host {@link DecisionModel} computes results through the async scheduler.
 *
 * The pack's version is the *model's* version, so the model identity is folded
 * into every call key (§4.1): upgrading the model invalidates cached results
 * rather than silently rewriting a saved workbook's history.
 *
 * The real integration (e.g. TypeSafe Jev) is a host-side port swap — implement
 * {@link DecisionModel} and hand it to {@link decisionPort}. The core never
 * depends on any AI vendor. {@link mockDecisionModel} ships deterministic canned
 * decisions for demos and tests.
 */

import type {
  AsyncArgValue,
  AsyncPort,
  AsyncRequest,
  AsyncResult,
  CellValue,
  FunctionPack,
} from '@tanstack/spreadsheet-core'

/** A typed, calibrated decision: a choice plus its confidence in [0,1]. */
export interface Decision {
  choice: string
  confidence: number
}

/**
 * The host decision model. Same input → same output (cacheable). `version` is
 * folded into every call key, so bumping it refires every call site.
 */
export interface DecisionModel {
  readonly id: string
  readonly version: string
  /** Classify `value` into one of `labels`, with a confidence. */
  decide: (value: CellValue, labels: Array<string>) => Decision
  /** Probability in [0,1] that `statement` holds for `value`. */
  probability: (value: CellValue, statement: string) => number
  /** Yes/no decision for `question` about `value`. */
  bool: (value: CellValue, question: string) => boolean
}

/** A keyword rule for {@link mockDecisionModel}. */
export interface DecisionRule {
  match: RegExp
  choice: string
  confidence: number
}

export interface MockModelOptions {
  id?: string
  version?: string
  rules?: Array<DecisionRule>
  /** Choice + confidence when no rule matches (low confidence → flagged for review). */
  fallback?: { choice: string; confidence: number }
}

/**
 * A deterministic mock decision model. Classifies by the first matching rule;
 * `probability` derives from matched confidence; `bool` thresholds probability
 * at 0.5. Pure and seed-free — identical inputs always yield identical outputs.
 */
export function mockDecisionModel(opts: MockModelOptions = {}): DecisionModel {
  const rules = opts.rules ?? []
  const fallback = opts.fallback ?? {
    choice: 'Uncategorized',
    confidence: 0.42,
  }

  const hit = (value: CellValue): DecisionRule | undefined => {
    const text = String(value ?? '')
    return rules.find((r) => r.match.test(text))
  }

  return {
    id: opts.id ?? 'mock-decision',
    version: opts.version ?? '1',
    decide(value, labels) {
      const h = hit(value)
      if (h && (labels.length === 0 || labels.includes(h.choice))) {
        return { choice: h.choice, confidence: h.confidence }
      }
      return { ...fallback }
    },
    probability(value, statement) {
      const h = hit(value)
      // Confidence that the rule's choice equals the asked-about statement.
      if (h && statement.toLowerCase().includes(h.choice.toLowerCase()))
        return h.confidence
      return h ? 1 - h.confidence : fallback.confidence
    },
    bool(value, question) {
      return this.probability(value, question) >= 0.5
    },
  }
}

const NAMES = {
  choice: 'JEV.CHOICE',
  confidence: 'JEV.CONFIDENCE',
  prob: 'JEV.PROB',
  if: 'JEV.IF',
} as const

/**
 * Build the `JEV` function pack for a model. Scalar-argument form (labels are a
 * comma-separated string, e.g. `=JEV.CHOICE(A2,"Cloud,Software,Travel")`) so no
 * evaluator range support is required. The pack version is the model version.
 */
export function decisionPack(model: DecisionModel): FunctionPack {
  const value = { name: 'value', type: 'any' as const }
  return {
    name: 'JEV',
    version: model.version,
    functions: [
      {
        name: NAMES.choice,
        kind: 'async',
        minArgs: 2,
        maxArgs: 2,
        version: model.version,
        description: `Classify a value into one of the comma-separated labels (${model.id}).`,
        returns: 'string',
        args: [value, { name: 'labels', type: 'string', acceptsRange: true }],
      },
      {
        name: NAMES.confidence,
        kind: 'async',
        minArgs: 2,
        maxArgs: 2,
        version: model.version,
        description: 'Calibrated confidence [0,1] of the matching JEV.CHOICE.',
        returns: 'number',
        args: [value, { name: 'labels', type: 'string', acceptsRange: true }],
      },
      {
        name: NAMES.prob,
        kind: 'async',
        minArgs: 2,
        maxArgs: 2,
        version: model.version,
        description: 'Probability [0,1] that a statement holds for a value.',
        returns: 'number',
        args: [value, { name: 'statement', type: 'string' }],
      },
      {
        name: NAMES.if,
        kind: 'async',
        minArgs: 2,
        maxArgs: 2,
        version: model.version,
        description: 'Yes/no decision for a question about a value.',
        returns: 'boolean',
        args: [value, { name: 'question', type: 'string' }],
      },
    ],
  }
}

function parseLabels(v: AsyncArgValue | undefined): Array<string> {
  // A range argument arrives as a 2D grid; flatten it to label strings. The
  // comma-separated string form (`"Cloud,Software"`) keeps working.
  if (Array.isArray(v)) {
    return v
      .flat()
      .map((x) => String(x ?? '').trim())
      .filter(Boolean)
  }
  return String(v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

/** Delay without depending on DOM/Node timer typings (ES2022 lib only). */
const timers = globalThis as unknown as {
  setTimeout: (cb: () => void, ms: number) => unknown
}
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => timers.setTimeout(resolve, ms))

/** The value being classified — a scalar (a range argument collapses to its first cell). */
function scalarArg(v: AsyncArgValue | undefined): CellValue {
  if (Array.isArray(v)) return v[0]?.[0] ?? null
  return v ?? null
}

/** Compute one decision-function result from the model. */
function computeDecision(
  model: DecisionModel,
  name: string,
  args: Array<AsyncArgValue>,
): CellValue {
  const a0 = scalarArg(args[0])
  switch (name.toUpperCase()) {
    case NAMES.choice:
      return model.decide(a0, parseLabels(args[1])).choice
    case NAMES.confidence:
      return model.decide(a0, parseLabels(args[1])).confidence
    case NAMES.prob:
      return model.probability(a0, String(args[1] ?? ''))
    case NAMES.if:
      return model.bool(a0, String(args[1] ?? ''))
    default:
      return { kind: 'error', code: '#NAME?' }
  }
}

export interface DecisionPortOptions {
  /** Simulated latency per batch (ms). Default 0. */
  latency?: number
  /** Called with the batch size each time a batch executes (for inspection/tests). */
  onBatch?: (name: string, size: number) => void
}

/**
 * A host {@link AsyncPort} that resolves `JEV.*` requests from a model. Batches
 * (the scheduler groups by function name) resolve together; a configurable
 * latency simulates the ~100 ms/call decision model.
 */
export function decisionPort(
  model: DecisionModel,
  opts: DecisionPortOptions = {},
): AsyncPort {
  return {
    async execute(
      name: string,
      requests: Array<AsyncRequest>,
    ): Promise<Array<AsyncResult>> {
      opts.onBatch?.(name, requests.length)
      if (opts.latency) await sleep(opts.latency)
      return requests.map((req) => ({
        key: req.key,
        value: computeDecision(model, name, req.args),
      }))
    },
  }
}
