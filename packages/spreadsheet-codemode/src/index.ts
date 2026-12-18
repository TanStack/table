export {
  compileCodeFunction,
  hashSource,
  unsafeInProcessExecutor,
} from './compile'
export type {
  CodeFunctionSpec,
  CompiledCodeFunction,
  CodeExecutor,
} from './compile'

export { stageFunction, approveAndRegister } from './authoring'
export type { Example, ExampleResult, StagedFunction } from './authoring'

export {
  registerCompiled,
  exportCodeFunctions,
  rehydrateCodeFunctions,
} from './persist'
export type { CodeFunctionRecord } from './persist'

// The agent read/build toolkit moved to its own package,
// `@tanstack/spreadsheet-agent` (A1-addressed, on the core graph queries).
// Code Mode is now only authoring: compile / stage / approve / persist.
