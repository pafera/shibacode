// ESLint flat config (QUA-6: this repo had zero linting despite six
// `eslint-disable` comments in gui/src that nothing was honouring).
//
// Deliberately relaxed vs. the recommended presets, because the goal is a
// gate that is GREEN on the current tree, not a wall of noise nobody reads:
//   - Using `recommended` (not `recommendedTypeChecked`) from typescript-eslint:
//     the type-checked variant needs a `parserOptions.project` wired to
//     tsconfig.json and would add rules like `no-unsafe-assignment` that fire
//     hundreds of times across existing, working code.
//   - `@typescript-eslint/no-explicit-any`: warn (QUA-7). The codebase still
//     uses `any` at Tauri IPC boundaries (`invoke<T>` results, mock payloads,
//     DOM/global properties the lib types don't carry) — `warn` so those
//     don't fail the build, while the count is bounded separately by
//     `scripts/check-ts-any.sh` so the holes can only shrink.
//   - `@typescript-eslint/no-unused-vars`: warn, not error, and only for the
//     default case — `tsc --noEmit` (already a separate CI gate) already
//     catches unused locals under `strict`; this is a backstop, not the
//     primary enforcement.
//   - `react-refresh/only-export-components`: off. This plugin's rule is for
//     Vite's HMR fast-refresh boundary; the app doesn't lean on component-only
//     module exports as a convention, and turning it on would flag existing
//     files that mix a component with helpers/types on purpose.
//
// Load-bearing rules, kept at their real severity:
//   - `react-hooks/rules-of-hooks`: error. Catches actual bugs (hooks called
//     conditionally / outside components).
//   - `react-hooks/exhaustive-deps`: warn. This is the rule the six existing
//     `eslint-disable-next-line` comments in gui/src reference; enabling it
//     is the whole point of QUA-6. `warn` so a deliberate, commented
//     omission (all six existing cases) does not fail the build, while a new
//     *unsuppressed* gap still shows up.
//   - `eslint-plugin-react-hooks` v7 bundles the React Compiler's rule set
//     (`purity`, `set-state-in-effect`, `refs`, `globals`, `immutability`,
//     …) under its `recommended` config alongside the two classic rules.
//     Those compiler rules fire ~30 times across existing, working code
//     (e.g. reading a ref during render in StatusBar's TPS calc) — real
//     patterns predating this config, not regressions. We do NOT pull in
//     `reactHooks.configs.recommended`; only `rules-of-hooks` and
//     `exhaustive-deps` are enabled below.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";

export default tseslint.config(
  { ignores: ["dist/**", "src-tauri/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-refresh/only-export-components": "off",
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": "warn",
    },
  },
);
