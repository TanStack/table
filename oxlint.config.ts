import { readdirSync } from 'node:fs'
import path from 'node:path'
import pluginReact from '@eslint-react/eslint-plugin'
import { tanstackConfig } from '@tanstack/oxlint-config'
import solidRecommended from 'eslint-plugin-solid/configs/recommended'
import { defineConfig } from 'oxlint'
import type { DummyRuleMap, OxlintConfig, OxlintOverride } from 'oxlint'

/** `@eslint-react` recommended, minus the hooks rules Oxlint runs natively */
const eslintReactRules = Object.fromEntries(
  Object.entries(pluginReact.configs.recommended.rules ?? {}).filter(
    ([name]) =>
      name !== '@eslint-react/rules-of-hooks' &&
      name !== '@eslint-react/exhaustive-deps',
  ),
) as DummyRuleMap

const featuresDir = path.join(
  import.meta.dirname,
  'packages/table-core/src/features',
)
const features = readdirSync(featuresDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

// Modules a feature imports from another feature it depends on. Anything else
// goes through `src/core/featureStubs.ts`, so a table only bundles the
// features it registers.
const featureDependencies: Record<string, Array<string>> = {
  'column-faceting': ['column-filtering/filterRowsUtils'],
  'column-grouping': [
    'column-ordering/columnOrderingFeature.utils',
    'row-aggregation/rowAggregationFeature.utils',
  ],
  'column-resizing': ['column-sizing/columnSizingFeature.utils'],
  'global-filtering': ['column-filtering/filterFns'],
}

const featureBoundaryMessage =
  'Call another feature through src/core/featureStubs.ts so tables that do not register it do not bundle it.'

// Type-only `.types` modules may be imported from anywhere
const featureBoundaries: Array<OxlintOverride> = [
  {
    files: ['packages/table-core/src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/features/**', '!**/features/**/*.types'],
              message: featureBoundaryMessage,
            },
          ],
        },
      ],
    },
  },
  ...features.map((feature): OxlintOverride => ({
    files: [`packages/table-core/src/features/${feature}/**/*.ts`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              // The last matching pattern wins, as in .gitignore
              group: [
                '../*/**',
                '!../../**',
                '../../features/**',
                `!../${feature}/**`,
                `!../../features/${feature}/**`,
                '!**/*.types',
                ...(featureDependencies[feature] ?? []).map(
                  (module) => `!../${module}`,
                ),
              ],
              message: featureBoundaryMessage,
            },
          ],
        },
      ],
    },
  })),
]

const config: OxlintConfig = defineConfig({
  extends: [tanstackConfig],
  // Not inherited through `extends`
  env: tanstackConfig.env,
  ignorePatterns: [
    ...tanstackConfig.ignorePatterns,
    '**/*.gen.ts',
    // Linted by its own ESLint config, which parses `.gts` templates
    'packages/ember-table/**',
  ],
  rules: {
    'no-case-declarations': 'off',
    'no-shadow': 'off',
    'no-empty-function': 'off',
    'tanstack/type-parameter-naming': 'off',
    'typescript/no-unnecessary-condition': 'warn',
    'typescript/no-unsafe-function-type': 'off',
    'typescript/prefer-for-of': 'off',
  },
  overrides: [
    ...featureBoundaries,
    {
      // With `emitDecoratorMetadata`, a type-only import can drop metadata that
      // a decorated member needs at runtime
      files: [
        'packages/angular-table/**',
        'packages/angular-table-devtools/**',
      ],
      rules: {
        'typescript/consistent-type-imports': 'off',
      },
    },
    {
      files: ['packages/react-table/**', 'packages/react-table-devtools/**'],
      plugins: ['react'],
      jsPlugins: [
        '@eslint-react/eslint-plugin',
        'eslint-plugin-react-compiler',
      ],
      rules: {
        ...eslintReactRules,
        'react-compiler/react-compiler': 'error',
        'react/rules-of-hooks': 'error',
        'react/exhaustive-deps': 'error',
      },
    },
    {
      files: ['packages/react-table/**/createTableHook.tsx'],
      rules: {
        '@eslint-react/purity': 'off',
      },
    },
    {
      files: ['packages/table-devtools/**'],
      jsPlugins: ['eslint-plugin-solid'],
      rules: solidRecommended.rules as DummyRuleMap,
    },
  ],
})

export default config
