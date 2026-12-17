# Changelog

All notable changes to **design-guard** are documented in this file.

## [0.3.0] - 2026-12-18

### Added
- **Flutter & Flutter Web Support (`.dart`):** Added `FlutterAdapter` in `@madhavsharmaofficial/design-guard-adapter-native` powered by `web-tree-sitter@0.25.10` (`tree-sitter-dart.wasm`).
  - `ssr/no-browser-globals-in-ssr`: catches unguarded `dart:html`, `package:web/`, and `dart:js_interop` browser globals while respecting `if (dart.library.html)` conditional imports, `kIsWeb` guards (`if (kIsWeb)`, `!kIsWeb` `else`/ternary, early `return`/`throw`), and local declarations.
  - `flutter/no-deprecated-raised-button`, `flutter/no-deprecated-flat-button`, `flutter/no-deprecated-outline-button`: auto-fix migrations to `ElevatedButton`, `TextButton`, and `OutlinedButton`.
  - `ds/no-raw-element`, `token/no-hardcoded-color`, `token/no-hardcoded-spacing`, and `a11y/flutter-image-label` checks across Material/Cupertino widgets.
- **CLI, MCP, Dashboard & VS Code:** Registered `'flutter'` across MCP `generate_guarded_component`, Dashboard live samples, polyglot fixtures, `pubspec.yaml` / `dart` VS Code activation, and GitHub Marketplace Action listing.

## [0.2.2] - 2026-12-16

### Fixed & Added
- **Zero-False-Positive Precision Pass (`adapter-react-family`):** Ignores `<input type="hidden">`, `<label>`/`<Label>` wrapped inputs, `{...props}` spread primitives inside `components/ui/*`, and CSS-variable-incompatible `next/og` `ImageResponse` routes (validated across 151 files in `shadcn-ui/next-template`, `shadcn-ui/taxonomy`, and `nextjs/saas-starter`).
- **Official MCP Registry & VS Code Packaging:** Added `"mcpName": "io.github.madhav669/design-guard"` to `@madhavsharmaofficial/design-guard-mcp`, root `server.json`, Windows `.cmd` support + Marketplace/Open VSX metadata for `extensions/vscode`.

## [0.2.1] - 2026-12-16

### Fixed
- **CLI & Dashboard Server:** Positional file args after value flags (`--framework`, `--from`, `--to`, `--port`, `--preset`) no longer confuse flag values for paths; static asset serving enforces `realpathSync` symlink containment.
- **Seamless Init:** Guarded JSON merging against `null` / primitive JSON files, and inserted pre-commit hook snippet before any trailing `exit 0`.
- **Vue `.sync` Codemod:** Fixed regex truncation when expressions contain nested single/double quotes (e.g., `:title.sync="fn('arg')"`).
- **React Adapter:** Added `NoSubstitutionTemplateLiteral` support in JSX attributes (catching ``target={`_blank`}``) and resolved named import aliases (`import { Button as DSButton }`).
- **MCP Generator:** Sanitized starter template identifiers/JSDoc comments, framed untrusted specs in `<component-spec>` XML tags, and extracted prose-wrapped fenced LLM responses.
- **LSP & Core Resilience:** Added defensive incremental `range` application in `didChange`, `chmod`/`readFile` per-file error recovery in `checkDirectory`, `4/8`-digit alpha hex colors, `rem`/`em` spacing units, `null`-safe token matching, single-line CSS var parsing, and `components/` / `src/ui/` auto-discovery.

## [0.2.0] - 2026-12-16

### Added
- **Zero-config Presets (`--preset shadcn|radix|mui|tailwind`):** Auto-detects stack presets from `components.json` and `package.json` during `design-guard init`.
- **Zero-config Token & Component Auto-Discovery:** Automatically merges W3C DTCG `tokens.json`, Tailwind v4 `@theme` / `:root` CSS variables, and `src/components` into `design-guard.config.json`.
- **New AST Governance Rules:**
  - `tailwind/no-arbitrary-value` (detection + auto-fix for Tailwind arbitrary values).
  - `a11y/no-clickable-div` (flags non-semantic clickable `<div>` / `<span>` without ARIA `role`).
  - `ds/no-unknown-prop` and `ds/invalid-variant` (catches hallucinated DS props and invalid variants).
- **PR Compliance Scorecard:** `design-guard check --summary` outputs a Markdown compliance summary table.
- **LSP, Seamless Init & Test Hardening:** `design-guard lsp --stdio`, auto-wired scripts/hooks/MCP/CI on `init`, zero-false-positive test suites across all 7 frameworks, and `npm run test:coverage`.

## [0.1.0] - 2026-12-14

### Added
- `@design-guard/core`: Token registry (`colors`, `spacing`, `radii`, `typography`), config loader, reverse-offset-safe patcher, pluggable LLM fallback, and `DesignGuardEngine`.
- `@design-guard/adapter-react-family`: `ts-morph` AST governance, a11y, SSR-safety, and migration codemods for **React**, **Next.js (14 → 16)**, and **React Native (0.74 → 0.84)**.
- `@design-guard/adapter-svelte`: `svelte/compiler` AST checks and **Svelte 3/4 → 5 Runes** (`$props()`, `$derived()`) codemods.
- `@design-guard/adapter-vue`: `@vue/compiler-sfc` AST checks (`v-for` `:key`, `img` alt) and **Vue 2 `.sync` → Vue 3 `v-model:`** codemod.
- `@design-guard/adapter-native`: `web-tree-sitter` WASM AST checks and codemods for **Swift (SwiftUI)** and **Kotlin (Jetpack Compose Material 2 → 3)**.
- `@design-guard/mcp-server`: MCP stdio server (`list_design_tokens`, `list_components`, `check_code`, `migrate_code`, `generate_guarded_component`).
- `design-guard` CLI: `init`, `check`, `migrate`, `mcp`, and `ui` commands.
- `@design-guard/dashboard`: Interactive Web Studio & AST Playground.
