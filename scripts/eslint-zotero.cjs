// ESLint for Nodus for Zotero: `npm run lint:zotero`.
// The repository's own config lints only TypeScript; the plugin is plain JavaScript that runs
// inside Zotero (Firefox chrome code), so it has its own globals and a few rules of its own.
module.exports = {
  root: true,
  parserOptions: { ecmaVersion: 2024, sourceType: 'module' },
  env: { browser: true, es2024: true, worker: true, node: true },
  extends: ['eslint:recommended'],
  globals: {
    Zotero: 'readonly', ZoteroPane: 'readonly', Cu: 'readonly', Ci: 'readonly', Cc: 'readonly', Cr: 'readonly',
    Components: 'readonly', Services: 'readonly', ChromeUtils: 'readonly', ChromeWorker: 'readonly',
    IOUtils: 'readonly', PathUtils: 'readonly', NS: 'readonly',
  },
  rules: {
    'no-empty': 'off',
    // A deliberately unused binding: a rest sibling that drops a key, or a name starting with _.
    'no-unused-vars': ['error', { ignoreRestSiblings: true, argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    // Text cleaning strips control characters on purpose.
    'no-control-regex': 'off',
    // Polling loops are written `while (true)` with their exits inside.
    'no-constant-condition': ['error', { checkLoops: false }],
    // Block-level functions are standard since ES2015 (ESLint 9 dropped this from recommended).
    'no-inner-declarations': 'off',
  },
  overrides: [
    {
      // Zotero calls the bootstrap hooks by name; the file is a classic script.
      files: ['zotero-plugin/bootstrap.js'],
      env: { node: false },
      parserOptions: { sourceType: 'script', ecmaFeatures: { globalReturn: false } },
    },
  ],
};
