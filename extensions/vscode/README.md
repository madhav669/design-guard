# Design Guard for VS Code / Cursor / Antigravity

Live Design System AST diagnostics and 1-click Quick Fixes powered by `design-guard lsp --stdio`.

## How It Works
- Runs **`Design Guard: Initialize Config`** (`design-guard.init`) from the Command Palette or prompts once on `components.json` / `package.json` / `pubspec.yaml` workspaces when `design-guard.config.json` is not present yet.
- Starts `design-guard lsp --stdio` automatically once `design-guard.config.json` exists.
- Prefers your local `node_modules/.bin/design-guard` install and falls back to `npx -y @madhavsharmaofficial/design-guard lsp --stdio`.
- Streams diagnostics and `Quick Fix` code actions across React, Next.js, React Native, Svelte, Vue, SwiftUI, Jetpack Compose, and Flutter / Flutter Web.

## Install
- [VS Code Marketplace (`madhav669.design-guard-vscode`)](https://marketplace.visualstudio.com/items?itemName=madhav669.design-guard-vscode)
- [Open VSX (`madhav669/design-guard-vscode`)](https://open-vsx.org/extension/madhav669/design-guard-vscode)

## Local Development & VSIX Packaging
```bash
cd extensions/vscode
npm install
npm run build
npm run package
```
Press `F5` in VS Code to launch the Extension Development Host, or install the generated `.vsix` via `code --install-extension design-guard-vscode-0.2.2.vsix`.
