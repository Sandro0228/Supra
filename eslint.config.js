/* ESLint (D1): catches likely bugs, not style (Prettier does style). No package.json in this project, so this file
   imports nothing: the rules are ESLint's own "recommended" bug rules written out, and the globals are the browser
   features the code uses. Run: npx --yes eslint@10.16.0 (CI runs the same). */
const browser = Object.fromEntries(
  [
    'window',
    'document',
    'navigator',
    'location',
    'history',
    'localStorage',
    'console',
    'crypto',
    'atob',
    'btoa',
    'fetch',
    'setTimeout',
    'clearTimeout',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'createImageBitmap',
    'matchMedia',
    'getComputedStyle',
    'Blob',
    'CSS',
    'DOMParser',
    'FileReader',
    'Image',
    'ResizeObserver',
    'TextDecoder',
    'TextEncoder',
    'URL',
    'URLSearchParams'
  ].map(k => [k, 'readonly'])
);
// libraries and classic scripts that put a value on window (js/README.md rule 5)
const libs = { QRCode: 'readonly', XLSX: 'readonly', SupraLogo: 'readonly' };
const rules = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
  'no-redeclare': 'error',
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-dupe-else-if': 'error',
  'no-duplicate-case': 'error',
  'no-unreachable': 'error',
  'no-const-assign': 'error',
  'no-func-assign': 'error',
  'no-import-assign': 'error',
  'no-self-assign': 'error',
  'no-self-compare': 'error',
  'no-cond-assign': ['error', 'except-parens'],
  'no-constant-binary-expression': 'error',
  'no-unsafe-finally': 'error',
  'no-unsafe-negation': 'error',
  'no-unsafe-optional-chaining': 'error',
  'no-shadow-restricted-names': 'error',
  'no-sparse-arrays': 'error',
  'no-loss-of-precision': 'error',
  'no-compare-neg-zero': 'error',
  'no-obj-calls': 'error',
  'no-empty-pattern': 'error',
  'no-debugger': 'error',
  'getter-return': 'error',
  'no-setter-return': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'no-fallthrough': 'error'
};
export default [
  {
    files: ['js/*.js', 'supabase/functions/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...browser, ...libs } },
    rules
  },
  {
    files: ['dash.js', 'i18n.js', 'names.js', 'brand.js', 'config.js', 'tests/e2e/mock-supabase.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...browser, ...libs } },
    rules
  }
];
