// CI check: find names that are used but never defined / imported (they build fine, then crash
// in the browser). Only this one rule — the project's full lint config (eslint.config.js) has
// older style findings that are cleaned up separately.   Run: npm run lint:undef
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

export default [
  { ignores: ['dist'] },
  {
    files: ['**/*.{js,jsx}'],
    // the plugins are registered (rules off) only so existing "eslint-disable react-hooks/..."
    // comments in the code are understood
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: { 'no-undef': 'error' },
  },
]
