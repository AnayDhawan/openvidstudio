import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [...cloudflare.ignorePatterns, '**/.*/**', 'plugins/**', 'reference/**', '**/dist/**', 'packages/mcp-server/templates/**', 'packages/mcp-server/docs/**'],
  // Some files carry ESLint disable comments for projects that run ESLint on them.
  // typeCheck: config 0.3.0 turns on a full TypeScript check inside lint, which also hits the
  // eval and test fixtures that have no React types. Each package runs `tsc --noEmit` instead.
  options: { ...cloudflare.options, reportUnusedDisableDirectives: 'off', typeCheck: false },
  rules: {
    // Style preferences this project does not enforce.
    '@nkzw/no-instanceof': 'off',
    curly: 'off',
    'import/consistent-type-specifier-style': 'off',
    'import/no-namespace': 'off',
    'object-shorthand': 'off',
    'quality/no-array-filter-map': 'off',
    'quality/no-chained-type-assertions': 'off',
    'quality/no-conditional-empty-object-spread': 'off',
    'quality/no-known-value-widening': 'off',
    'quality/no-unknown-returns': 'off',
    'typescript/array-type': 'off',
    'typescript/consistent-type-imports': 'off',
    'unicorn/catch-error-name': 'off',
    'unicorn/consistent-function-scoping': 'off',
    'unicorn/no-hex-escape': 'off',
    'unicorn/no-typeof-undefined': 'off',
    'unicorn/no-useless-promise-resolve-reject': 'off',
    'unicorn/no-useless-spread': 'off',
    'unicorn/numeric-separators-style': 'off',
    'unicorn/prefer-at': 'off',
    'unicorn/prefer-dom-node-append': 'off',
    'unicorn/prefer-import-meta-properties': 'off',
    'unicorn/prefer-number-properties': 'off',
    'unicorn/prefer-single-call': 'off',
    'unicorn/prefer-string-raw': 'off',
    'unicorn/prefer-string-replace-all': 'off',
    'unicorn/prefer-top-level-await': 'off',
    'unicorn/text-encoding-identifier-case': 'off',
    // These can point at real bugs. Off only because they fail today and have not been worked through.
    'no-irregular-whitespace': 'off',
    'no-regex-spaces': 'off',
    'no-self-compare': 'off',
    // Logging to the console is intentional here.
    'no-console': 'off',
    // Type safety and framework rules, deferred: each finding needs its own decision.
    'quality/no-unsafe-dictionary-type': 'off',
    'react/immutability': 'off',
    'react/no-unescaped-entities': 'off',
    'typescript/no-misused-spread': 'off',
    'typescript/no-non-null-assertion': 'off',
    'typescript/no-unnecessary-type-assertion': 'off',
    'typescript/no-unsafe-argument': 'off',
    'typescript/no-unsafe-assignment': 'off',
    'typescript/no-unsafe-call': 'off',
    'typescript/no-unsafe-member-access': 'off',
    'typescript/no-unsafe-return': 'off',
    'typescript/no-unsafe-type-assertion': 'off',
    'typescript/require-array-sort-compare': 'off',
    'typescript/unbound-method': 'off',
    'typescript/use-unknown-in-catch-callback-variable': 'off',
    // Off for a reason specific to this project.
    // `new Promise((r) => setTimeout(r, ms))` and `server.close(resolve)` are intended.
    'no-promise-executor-return': 'off',
    // Passing the caught error as `cause` needs the ES2022 lib; the packages target ES2020.
    'preserve-caught-error': 'off',
    // Lazy `require` in the CommonJS builds is intentional.
    'typescript/no-require-imports': 'off',
  },
  overrides: [
    // Its request handlers are async and catch their own errors.
    {
      files: ['packages/mcp-server/src/remotionBridge.ts'],
      rules: {
        '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { arguments: false } }],
      },
    },
    // Tests keep unused helpers and swallow expected errors.
    {
      files: ['packages/mcp-server/scripts/tests/**'],
      rules: {
        'no-useless-assignment': 'off',
        'unicorn/prefer-set-has': 'off',
        'no-unused-vars': 'off',
        'no-empty': 'off',
      },
    },
    // Fixture app used by the evals; left as it is.
    {
      files: ['evals/acme-tasks/**'],
      rules: {
        'react/button-has-type': 'off',
      },
    },
  ],
});
