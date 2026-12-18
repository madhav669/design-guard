<p align="center">
  <img src="docs/images/banner.jpg" alt="design-guard — Multi-Framework AST Governance, Codemod Migration & MCP Registry" width="100%" />
</p>

<h1 align="center">design-guard</h1>

<p align="center">
  <strong>Multi-framework AI-era Design System Governance, Deterministic AST Codemod CLI, MCP Registry Server, and Interactive Studio.</strong>
</p>

<p align="center">
  <a href="https://github.com/madhav669/design-guard/actions/workflows/ci.yml"><img src="https://github.com/madhav669/design-guard/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
  <a href="https://github.com/madhav669/design-guard/releases"><img src="https://img.shields.io/github/v/release/madhav669/design-guard?include_prereleases&color=2563eb" alt="Release" /></a>
  <a href="https://glama.ai/mcp/servers/madhav669/design-guard"><img src="https://glama.ai/mcp/servers/madhav669/design-guard/badges/score.svg" alt="madhav669/design-guard MCP server" /></a>
  <a href="https://mcpservers.org/servers/madhav669/design-guard"><img src="https://mcpservers.org/badge.svg" alt="Listed on mcpservers.org" /></a>
  <a href="https://www.tensorblock.co/mcp/servers/github-madhav669-design-guard-e1a37d78"><img src="https://mcp-index.tensorblock.co/v1/servers/github-madhav669-design-guard-e1a37d78/badge.svg" alt="Indexed on TensorBlock MCP Index" /></a>
  <a href="https://mcprush.com/to/design-guard-mcp?ref=badge"><img src="https://mcprush.com/badge/design-guard-mcp/score.svg" alt="Design Guard MCP on mcprush" /></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=madhav669.design-guard-vscode"><img src="https://img.shields.io/visual-studio-marketplace/v/madhav669.design-guard-vscode?label=VS%20Code%20Marketplace&color=007acc" alt="VS Code Marketplace" /></a>
  <a href="https://open-vsx.org/extension/madhav669/design-guard-vscode"><img src="https://img.shields.io/open-vsx/v/madhav669/design-guard-vscode?label=Open%20VSX&color=a66bff" alt="Open VSX" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-339933.svg" alt="Node 22+" />
</p>

---

## Why `design-guard`?

In the AI coding era, coding agents and fast-moving teams routinely generate raw `<button>` tags, hardcoded `#hex` colors, unsafe Next.js SSR globals, and outdated framework patterns that silently erode design consistency.

**`design-guard`** solves this at four layers:
1. **Deterministic AST Governance (`check`):** Uses real compiler/parser ASTs (`ts-morph`, `svelte/compiler`, `@vue/compiler-sfc`, `web-tree-sitter` WASM) across **8 UI ecosystems**—never brittle regexes.
2. **Version-Targeted Codemods (`migrate`):** Automatically migrates legacy patterns (e.g., Next.js `14 → 16`, Svelte `3 → 5 Runes`, Vue `2 → 3`, SwiftUI `.foregroundColor → .foregroundStyle`, Jetpack Compose Material `2 → 3`, Flutter `RaisedButton` → `ElevatedButton`) with a reverse-offset-safe patch engine and optional LLM fallback.
3. **Live IDE Diagnostics & Quick Fixes (`lsp` + VS Code extension):** Streams real-time squigglies and 1-click Quick Fixes via `design-guard lsp --stdio` and [`extensions/vscode`](extensions/vscode).
4. **MCP Server & Constrained AI Loop (`mcp`):** Exposes your live tokens and component registry to AI coding agents over Model Context Protocol and auto-fixes generated components before they reach your codebase.

<p align="center">
  <img src="docs/images/mcp-self-correction-demo.gif" alt="design-guard MCP — AI Agent Self-Correction Loop Demo" width="100%" />
</p>

---

## Design Guard Studio

Launch the interactive web studio with `npx @madhavsharmaofficial/design-guard ui` to inspect AST diagnostics, preview codemod diffs across all 8 languages, browse your token registry, and test the constrained AI component generator:

<p align="center">
  <img src="docs/images/studio-preview.jpg" alt="Design Guard Studio — AST Playground, Token Registry, and Constrained AI Generator" width="100%" />
</p>

---

## Architecture

```mermaid
flowchart LR
  CLI["design-guard CLI / HTTP API"] --> Engine["@design-guard/core Engine"]
  MCP["@design-guard/mcp-server"] --> Engine
  Studio["apps/dashboard (Vite + React 19)"] --> CLI

  Engine --> ReactFamily["adapter-react-family (ts-morph)\nReact · Next.js · React Native"]
  Engine --> Svelte["adapter-svelte (svelte/compiler)\nSvelte 3/4/5"]
  Engine --> Vue["adapter-vue (@vue/compiler-sfc)\nVue 2/3"]
  Engine --> Native["adapter-native (web-tree-sitter)\nSwift · Kotlin · Flutter"]
```

---

## Supported Frameworks & Parsers

| Framework | AST Engine | Governance & A11y Checks | Deterministic Codemods |
| :--- | :--- | :--- | :--- |
| **React** | `ts-morph` | Raw elements, hex/px tokens, `img` alt, `input` label, deprecated DS props | Deprecated prop renames, CSS token var replacement |
| **Next.js** | `ts-morph` | SSR `window`/`document`/`localStorage` guard, `next/image`, `next/link` | `'use client'` injection, `next/legacy/image` → `next/image`, `await cookies()`/`headers()` |
| **React Native** | `ts-morph` | Raw `TouchableOpacity`/`Pressable`/`TextInput`, `accessibilityLabel`, hex tokens | Deprecated `AsyncStorage` detection, DS prop normalization |
| **Svelte** | `svelte/compiler` | Raw elements, `img` alt, `<style>` & inline hex tokens | Svelte 3/4 → Svelte 5 Runes (`export let` → `$props()`, `$:` → `$derived()`) |
| **Vue** | `@vue/compiler-sfc` | Raw elements, `v-for` `:key`, `img` alt, `<style>` hex tokens | Vue 2 `.sync` → Vue 3 `v-model:prop`, CSS token var replacement |
| **Swift** | `web-tree-sitter` (WASM) | Raw `Button`/`TextField`, `Color` literals, `Image` `.accessibilityLabel` | `.foregroundColor` → `.foregroundStyle` |
| **Kotlin** | `web-tree-sitter` (WASM) | Raw `Button`/`TextField`, `Color(0xFF...)`, `.dp` tokens, `Image` `contentDescription` | Material 2 → Material 3 import migration |
| **Flutter & Flutter Web** | `web-tree-sitter` (WASM) | Raw Material/Cupertino buttons & fields, `Color(0x...)`, `EdgeInsets`, `Image` `semanticLabel`, unguarded `dart:html` / `package:web` (`kIsWeb`) | `RaisedButton`/`FlatButton`/`OutlineButton` → Material 3 widgets |

---

## Monorepo Packages

| Package | Path | Description |
| :--- | :--- | :--- |
| `@design-guard/core` | [`packages/core`](packages/core) | Token registry, config loader, reverse-offset patcher, LLM provider interface, and engine |
| `@design-guard/adapter-react-family` | [`packages/adapter-react-family`](packages/adapter-react-family) | Shared `ts-morph` JSX/TSX analyzer for React, Next.js, and React Native |
| `@design-guard/adapter-svelte` | [`packages/adapter-svelte`](packages/adapter-svelte) | `svelte/compiler` AST checker and Svelte 5 Runes codemodder |
| `@design-guard/adapter-vue` | [`packages/adapter-vue`](packages/adapter-vue) | `@vue/compiler-sfc` template/style checker and Vue 3 codemodder |
| `@design-guard/adapter-native` | [`packages/adapter-native`](packages/adapter-native) | `web-tree-sitter` WASM AST analyzer for SwiftUI, Jetpack Compose & Flutter |
| `@madhavsharmaofficial/design-guard-mcp` | [`packages/mcp-server`](packages/mcp-server) | Model Context Protocol stdio server + closed-loop AI component generator |
| `@madhavsharmaofficial/design-guard` | [`packages/cli`](packages/cli) | CLI entrypoint (`init`, `check`, `migrate`, `mcp`, `ui`) and Studio HTTP server |
| `@design-guard/dashboard` | [`apps/dashboard`](apps/dashboard) | Accessible Vite + React 19 Studio UI & multi-framework playground |

---

## Usage

### 1. Seamless 1-Command Setup

Install `@madhavsharmaofficial/design-guard` in your project and run `init` once:

```bash
npm install -D @madhavsharmaofficial/design-guard
npx design-guard init

# Or choose a zero-config preset explicitly (auto-detected from package.json / components.json)
npx design-guard init --preset shadcn   # shadcn | radix | mui | tailwind | default
```

`design-guard init` automatically wires:
- `design-guard.config.json` (default token & component registry)
- `package.json` scripts (`"lint:ds": "design-guard check ."`, `"ui:guard": "design-guard ui"`)
- `.mcp.json` (auto-connects Cursor, Claude Code, Codex, and Antigravity to `@madhavsharmaofficial/design-guard-mcp`)
- `.git/hooks/pre-commit` (blocks design-system violations before commit when `.git` exists)
- `.github/workflows/design-guard.yml` (runs `design-guard check .` on PRs)

*(Pass `--no-scripts`, `--no-mcp`, `--no-hooks`, or `--no-ci` to opt out of any step.)*

```bash
# Scan a directory across all 8 frameworks
npx @madhavsharmaofficial/design-guard check ./src

# JSON output for CI pipelines
npx @madhavsharmaofficial/design-guard check ./src --json
```

#### Post Compliance Scorecard on Every PR
Use the reusable GitHub Action ([`action.yml`](action.yml) · [GitHub Marketplace](https://github.com/marketplace/actions/design-guard)) in one line on any PR workflow (also writes a step summary):

```yaml
- uses: madhav669/design-guard@v0
  with:
    path: '.'
    comment: 'true'
```

Or run the CLI directly:

```yaml
name: Design Guard PR Scorecard
on: [pull_request]
jobs:
  scorecard:
    runs-on: ubuntu-latest
    permissions: { pull-requests: write, contents: read }
    steps:
      - uses: actions/checkout@v7
      - run: npx -y @madhavsharmaofficial/design-guard check . --summary > scorecard.md || true
      - env: { GH_TOKEN: "${{ secrets.GITHUB_TOKEN }}" }
        run: gh pr comment "${{ github.event.pull_request.number }}" --repo "${{ github.repository }}" --body-file scorecard.md
```

### 2. Migrate Between Versions
```bash
# Migrate Next.js 14 -> 16 (SSR safety, async cookies/headers, next/image)
npx @madhavsharmaofficial/design-guard migrate ./app/dashboard/page.tsx --framework nextjs --from 14 --to 16 --write

# Migrate Svelte 3/4 -> Svelte 5 Runes
npx @madhavsharmaofficial/design-guard migrate ./src/Counter.svelte --framework svelte --from 3 --to 5 --write

# Migrate Jetpack Compose Material 2 -> Material 3
npx @madhavsharmaofficial/design-guard migrate ./app/CardScreen.kt --framework kotlin --to material3 --write
```

### 3. Connect to AI Coding Agents (MCP)
Add `design-guard` to your Cursor, Claude, or Antigravity MCP config:

```json
{
  "mcpServers": {
    "design-guard": {
      "command": "npx",
      "args": ["-y", "@madhavsharmaofficial/design-guard-mcp"]
    }
  }
}
```

Available MCP tools: `list_design_tokens`, `list_components`, `check_code`, `migrate_code`, and `generate_guarded_component`.

### 4. Live IDE Squigglies & Quick Fixes (LSP)

Start the Language Server directly (works in Neovim, Zed, Helix, or via the included [`extensions/vscode`](extensions/vscode) client for VS Code / Cursor / Antigravity):

```bash
npx @madhavsharmaofficial/design-guard lsp --stdio
```

### 5. Launch the Interactive Studio
```bash
npx @madhavsharmaofficial/design-guard ui --port 4310
```

---

## Frequently Asked Questions (FAQ)

### How does `design-guard` stop AI coding agents from bypassing my design system?
Connect `@madhavsharmaofficial/design-guard-mcp` (auto-configured in `.mcp.json` by `design-guard init`). Coding agents call `list_design_tokens` and `list_components` before writing UI, `check_code` to audit their own output, and `generate_guarded_component` to run a closed-loop AST validate-and-auto-fix pass before returning code.

### Why use `design-guard` instead of regex or generic ESLint rules?
`design-guard` parses real compiler ASTs (`ts-morph` for React/Next.js/React Native, `svelte/compiler` for Svelte, `@vue/compiler-sfc` for Vue, and `web-tree-sitter` WASM for SwiftUI, Jetpack Compose, and Flutter / Flutter Web) and applies reverse-offset-safe patches—covering web, mobile, and native apps from a single token & component config.

### Does `design-guard` send my source code to external LLMs?
No, not during `check`, `lsp`, `list_design_tokens`, or `list_components`—all AST checks and deterministic codemods run 100% locally. An external LLM endpoint is only called if `OPENAI_API_KEY` or `DESIGN_GUARD_LLM_API_KEY` is explicitly configured and you invoke `generate_guarded_component` or a fallback migration with no deterministic patches.

---

## Ecosystem & Directories

- **GitHub Marketplace (Action):** [`madhav669/design-guard@v0`](https://github.com/marketplace/actions/design-guard)
- **VS Code Marketplace:** [`madhav669.design-guard-vscode`](https://marketplace.visualstudio.com/items?itemName=madhav669.design-guard-vscode)
- **Open VSX (Cursor / Windsurf):** [`madhav669/design-guard-vscode`](https://open-vsx.org/extension/madhav669/design-guard-vscode)
- **Official MCP Registry Manifest:** [`server.json`](server.json) (`io.github.madhav669/design-guard`)
- **HOL Guard:** Available as an opt-in MCP server (`mcp.design-guard`) in [hashgraph-online/hol-guard](https://github.com/hashgraph-online/hol-guard) ([descriptor](https://github.com/hashgraph-online/hol-guard/blob/main/contributions/mcp-servers/mcp.design-guard.json), [PR #10121](https://github.com/hashgraph-online/hol-guard/pull/10121)).
- **Glama MCP Directory:** [madhav669/design-guard](https://glama.ai/mcp/servers/madhav669/design-guard)
- **mcpservers.org:** [madhav669/design-guard](https://mcpservers.org/servers/madhav669/design-guard)
- **TensorBlock MCP Index:** [madhav669/design-guard](https://www.tensorblock.co/mcp/servers/github-madhav669-design-guard-e1a37d78)
- **npm:** [`@madhavsharmaofficial/design-guard`](https://www.npmjs.com/package/@madhavsharmaofficial/design-guard) & [`@madhavsharmaofficial/design-guard-mcp`](https://www.npmjs.com/package/@madhavsharmaofficial/design-guard-mcp)

## Development & Verification

```bash
npm install
npm run typecheck
npm run build
npm test
```

## Releases & Community

- **Releases & Changelog:** See [CHANGELOG.md](CHANGELOG.md) and [GitHub Releases](https://github.com/madhav669/design-guard/releases).
- **Contributing:** Read [CONTRIBUTING.md](CONTRIBUTING.md) and our [Code of Conduct](CODE_OF_CONDUCT.md).
- **Security:** See [SECURITY.md](SECURITY.md) for responsible disclosure.
- **License:** [MIT](LICENSE) © 2026 Madhav Sharma
