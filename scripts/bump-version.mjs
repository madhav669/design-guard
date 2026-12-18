#!/usr/bin/env node
/**
 * Bumps the version across all publishable workspace packages, internal
 * @madhavsharmaofficial/design-guard-* dependencies, VS Code extension,
 * server.json, and action.yml.
 *
 * Usage: node scripts/bump-version.mjs <version>
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const nextVersion = process.argv[2]?.replace(/^v/, '');
if (!nextVersion || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(nextVersion)) {
  console.error('Usage: node scripts/bump-version.mjs <semver> (e.g. 0.3.1)');
  process.exit(1);
}

const rootDir = path.resolve(import.meta.dirname, '..');

const workspacePackages = [
  'packages/core/package.json',
  'packages/adapter-react-family/package.json',
  'packages/adapter-svelte/package.json',
  'packages/adapter-vue/package.json',
  'packages/adapter-native/package.json',
  'packages/mcp-server/package.json',
  'packages/cli/package.json',
  'extensions/vscode/package.json',
];

for (const relPath of workspacePackages) {
  const fullPath = path.join(rootDir, relPath);
  const pkg = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  pkg.version = nextVersion;
  if (pkg.dependencies) {
    for (const depName of Object.keys(pkg.dependencies)) {
      if (depName.startsWith('@madhavsharmaofficial/design-guard')) {
        pkg.dependencies[depName] = nextVersion;
      }
    }
  }
  fs.writeFileSync(fullPath, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`Updated ${relPath} -> ${nextVersion}`);
}

const serverJsonPath = path.join(rootDir, 'server.json');
const serverJson = JSON.parse(fs.readFileSync(serverJsonPath, 'utf8'));
serverJson.version = nextVersion;
if (Array.isArray(serverJson.packages)) {
  for (const entry of serverJson.packages) {
    if (entry && typeof entry === 'object' && 'version' in entry) {
      entry.version = nextVersion;
    }
  }
}
fs.writeFileSync(serverJsonPath, `${JSON.stringify(serverJson, null, 2)}\n`);
console.log(`Updated server.json -> ${nextVersion}`);

const actionYmlPath = path.join(rootDir, 'action.yml');
const actionYml = fs.readFileSync(actionYmlPath, 'utf8').replace(
  /^(\s*default:\s*['"])\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(['"])/m,
  `$1${nextVersion}$2`
);
fs.writeFileSync(actionYmlPath, actionYml);
console.log(`Updated action.yml -> ${nextVersion}`);

const vscodeReadmePath = path.join(rootDir, 'extensions/vscode/README.md');
const vscodeReadme = fs.readFileSync(vscodeReadmePath, 'utf8').replace(
  /design-guard-vscode-\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.vsix/g,
  `design-guard-vscode-${nextVersion}.vsix`
);
fs.writeFileSync(vscodeReadmePath, vscodeReadme);
console.log(`Updated extensions/vscode/README.md -> ${nextVersion}`);

execSync('npm install --package-lock-only', { cwd: rootDir, stdio: 'inherit' });
console.log(`\nBumped all release files to ${nextVersion}. Remember to update CHANGELOG.md before tagging v${nextVersion}.`);
