# Design Guard for VS Code / Cursor / Antigravity

Live Design System AST diagnostics and 1-click Quick Fixes powered by `design-guard lsp --stdio`.

## How It Works
- Activates automatically in any workspace containing `design-guard.config.json`.
- Prefers your local `node_modules/.bin/design-guard` install and falls back to `npx -y @madhavsharmaofficial/design-guard lsp --stdio`.
- Streams diagnostics and `Quick Fix` code actions across React, Next.js, React Native, Svelte, Vue, SwiftUI, and Jetpack Compose.

## Local Development & VSIX Packaging
```bash
cd extensions/vscode
npm install
npm run build
npm run package
```
Press `F5` in VS Code to launch the Extension Development Host, or install the generated `.vsix` via `code --install-extension design-guard-vscode-0.2.1.vsix`.
