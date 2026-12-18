# Contributing to Design Guard

Thank you for your interest in contributing to **design-guard**!

## Development Setup

```bash
git clone https://github.com/madhav669/design-guard.git
cd design-guard
npm install
npm run build
npm test
```

## Monorepo Layout

- `packages/core` — Core types, token registry, config loader, reverse-offset patcher, and engine.
- `packages/adapter-react-family` — React, Next.js, and React Native (`ts-morph` AST).
- `packages/adapter-svelte` — Svelte 3/4/5 (`svelte/compiler` AST).
- `packages/adapter-vue` — Vue 2/3 (`@vue/compiler-sfc` AST).
- `packages/adapter-native` — Swift, Kotlin & Flutter / Flutter Web (`web-tree-sitter` WASM AST).
- `packages/mcp-server` — Model Context Protocol server + constrained AI generator.
- `packages/cli` — `design-guard` CLI + local HTTP API server.
- `apps/dashboard` — Vite + React 19 Studio UI.

## Adding a New Framework Adapter

1. Create `packages/adapter-<name>` implementing `FrameworkAdapter` from `@design-guard/core`.
2. Use a real compiler or Tree-sitter AST parser (avoid regex-only syntax matching).
3. Emit deterministic `CodePatch` objects for auto-fixable rules and migrations.
4. Register the adapter in `packages/mcp-server/src/index.ts` (`createFullEngine`).
5. Add unit + edge-case tests in `src/*.test.ts` and sample code in `apps/dashboard/src/samples.ts`.

## Pull Request Rules

- All PRs must target `main` (direct pushes to `main` are protected).
- `npm run typecheck`, `npm run build`, and `npm test` must pass in CI.
- Keep functions small, documented, and free of duplicated logic.

## Releasing

1. Bump all publishable workspace packages, `extensions/vscode`, `server.json`, and `action.yml` in one command using `X.Y.Z` or `X.Y.Z-prerelease` format (build metadata `+...` is not accepted):
   ```bash
   npm run release:bump <version>
   ```
   *(Note: `@design-guard/dashboard` stays at `0.1.0` and is not versioned/published.)*
2. Update `CHANGELOG.md`, open a release PR to `main`, and merge it.
3. Switch back to `main`, pull the merged commit (`git checkout main && git pull --ff-only`), and push a matching `v<version>` tag (`git tag v<version> && git push origin v<version>`) to trigger `.github/workflows/release.yml` (GitHub Release, Open VSX via OIDC, Official MCP Registry via OIDC, VS Code Marketplace when `VSCE_PAT` is set, and npm when `NPM_TOKEN` or npm Trusted Publishing is configured).
