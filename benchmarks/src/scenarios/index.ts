import { aggregationScenarios, filterScenarios, sortScenarios } from './fns.ts'
import { realUseScenarios } from './real-use.ts'
import { rowModelScenarios } from './row-models.ts'
import type { Scenario } from '../types.ts'

export const scenarios: Array<Scenario> = [
  ...realUseScenarios,
  ...rowModelScenarios,
  ...sortScenarios,
  ...filterScenarios,
  ...aggregationScenarios,
]
