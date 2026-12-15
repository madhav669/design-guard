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
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-339933.svg" alt="Node 22+" />
</p>

---

## Why `design-guard`?

In the AI coding era, coding agents and fast-moving teams routinely generate raw `<button>` tags, hardcoded `#hex` colors, unsafe Next.js SSR globals, and outdated framework patterns that silently erode design consistency.

**`design-guard`** solves this at three layers:
1. **Deterministic AST Governance (`check`):** Uses real compiler/parser ASTs (`ts-morph`, `svelte/compiler`, `@vue/compiler-sfc`, `web-tree-sitter` WASM) across **7 UI ecosystems**—never brittle regexes.
2. **Version-Targeted Codemods (`migrate`):** Automatically migrates legacy patterns (e.g., Next.js `14 → 16`, Svelte `3 → 5 Runes`, Vue `2 → 3`, SwiftUI `.foregroundColor → .foregroundStyle`, Jetpack Compose Material `2 → 3`) with a reverse-offset-safe patch engine and optional LLM fallback.
3. **MCP Server & Constrained AI Loop (`mcp`):** Exposes your live tokens and component registry to AI coding agents over Model Context Protocol and auto-fixes generated components before they reach your codebase.

---

## Design Guard Studio

Launch the interactive web studio with `npx @madhavsharmaofficial/design-guard ui` to inspect AST diagnostics, preview codemod diffs across all 7 languages, browse your token registry, and test the constrained AI component generator:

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
  Engine --> Native["adapter-native (web-tree-sitter)\nSwift · Kotlin"]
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

---

## Monorepo Packages

| Package | Path | Description |
| :--- | :--- | :--- |
| `@design-guard/core` | [`packages/core`](packages/core) | Token registry, config loader, reverse-offset patcher, LLM provider interface, and engine |
| `@design-guard/adapter-react-family` | [`packages/adapter-react-family`](packages/adapter-react-family) | Shared `ts-morph` JSX/TSX analyzer for React, Next.js, and React Native |
| `@design-guard/adapter-svelte` | [`packages/adapter-svelte`](packages/adapter-svelte) | `svelte/compiler` AST checker and Svelte 5 Runes codemodder |
| `@design-guard/adapter-vue` | [`packages/adapter-vue`](packages/adapter-vue) | `@vue/compiler-sfc` template/style checker and Vue 3 codemodder |
| `@design-guard/adapter-native` | [`packages/adapter-native`](packages/adapter-native) | `web-tree-sitter` WASM AST analyzer for SwiftUI & Jetpack Compose |
| `@madhavsharmaofficial/design-guard-mcp` | [`packages/mcp-server`](packages/mcp-server) | Model Context Protocol stdio server + closed-loop AI component generator |
| `@madhavsharmaofficial/design-guard` | [`packages/cli`](packages/cli) | CLI entrypoint (`init`, `check`, `migrate`, `mcp`, `ui`) and Studio HTTP server |
| `@design-guard/dashboard` | [`apps/dashboard`](apps/dashboard) | Accessible Vite + React 19 Studio UI & multi-framework playground |

---

## Usage

### 1. Initialize & Check a Project
```bash
# Generate design-guard.config.json
npx @madhavsharmaofficial/design-guard init

# Scan a directory across all 7 frameworks
npx @madhavsharmaofficial/design-guard check ./src

# JSON output for CI pipelines
npx @madhavsharmaofficial/design-guard check ./src --json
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

### 4. Launch the Interactive Studio
```bash
npx @madhavsharmaofficial/design-guard ui --port 4310
```

---

## Ecosystem & Directories

- **HOL Guard:** Available as an opt-in MCP server (`mcp.design-guard`) in [hashgraph-online/hol-guard](https://github.com/hashgraph-online/hol-guard) ([descriptor](https://github.com/hashgraph-online/hol-guard/blob/main/contributions/mcp-servers/mcp.design-guard.json), [PR #10121](https://github.com/hashgraph-online/hol-guard/pull/10121)).
- **Glama MCP Directory:** [madhav669/design-guard](https://glama.ai/mcp/servers/madhav669/design-guard)
- **mcpservers.org:** [madhav669/design-guard](https://mcpservers.org/servers/madhav669/design-guard)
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
