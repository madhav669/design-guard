import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { writeDefaultConfig, type PresetName } from '@madhavsharmaofficial/design-guard-core';

export interface InitWiringOptions {
  force?: boolean;
  preset?: PresetName;
  skipScripts?: boolean;
  skipMcp?: boolean;
  skipHook?: boolean;
  skipCi?: boolean;
}

export interface InitWiringResult {
  configPath: string;
  updatedFiles: string[];
}

const PRE_COMMIT_MARKER = '# design-guard pre-commit';
const PRE_COMMIT_SNIPPET = `${PRE_COMMIT_MARKER}
if [ -f "design-guard.config.json" ]; then
  npx --no-install design-guard check . || exit 1
fi
`;

const WORKFLOW_YAML = `name: Design Guard
on:
  pull_request:
  push:
    branches: [main]

jobs:
  design-guard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: npm ci
      - run: npx --no-install design-guard check .
`;

async function mergeJsonFile(
  filePath: string,
  updater: (current: Record<string, unknown>) => Record<string, unknown> | null
): Promise<boolean> {
  let current: Record<string, unknown> = {};
  if (existsSync(filePath)) {
    try {
      const parsed = JSON.parse(await readFile(filePath, 'utf8')) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return false;
      }
      current = parsed as Record<string, unknown>;
    } catch {
      return false;
    }
  }
  const next = updater(current);
  if (!next) return false;
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return true;
}

/**
 * Initializes `design-guard.config.json` and auto-wires package.json scripts,
 * MCP config (`.mcp.json`), Git pre-commit hook, and GitHub Actions CI when applicable.
 */
export async function runSeamlessInit(
  cwd: string,
  options: InitWiringOptions = {}
): Promise<InitWiringResult> {
  const force = options.force ?? false;
  const configPath = await writeDefaultConfig(cwd, force, options.preset);
  const updatedFiles: string[] = [configPath];

  // 1. Wire package.json scripts if package.json exists
  const pkgPath = join(cwd, 'package.json');
  if (!options.skipScripts && existsSync(pkgPath)) {
    const changed = await mergeJsonFile(pkgPath, (pkg) => {
      const scripts = { ...((pkg.scripts as Record<string, string> | undefined) ?? {}) };
      let dirty = false;
      if (!scripts['lint:ds'] || force) {
        scripts['lint:ds'] = 'design-guard check .';
        dirty = true;
      }
      if (!scripts['ui:guard'] || force) {
        scripts['ui:guard'] = 'design-guard ui';
        dirty = true;
      }
      return dirty ? { ...pkg, scripts } : null;
    });
    if (changed) updatedFiles.push(pkgPath);
  }

  // 2. Wire .mcp.json so AI coding agents auto-discover design-guard MCP
  if (!options.skipMcp) {
    const mcpPath = join(cwd, '.mcp.json');
    const changed = await mergeJsonFile(mcpPath, (mcp) => {
      const servers = { ...((mcp.mcpServers as Record<string, unknown> | undefined) ?? {}) };
      if (servers['design-guard'] && !force) return null;
      servers['design-guard'] = {
        command: 'npx',
        args: ['-y', '@madhavsharmaofficial/design-guard-mcp'],
      };
      return { ...mcp, mcpServers: servers };
    });
    if (changed) updatedFiles.push(mcpPath);
  }

  // 3. Wire Git pre-commit hook safely (supports both standard .git dirs and worktree/submodule .git files)
  if (!options.skipHook) {
    const dotGitPath = join(cwd, '.git');
    let gitHooksDir: string | null = null;
    if (existsSync(dotGitPath)) {
      try {
        const dotGitStat = statSync(dotGitPath);
        if (dotGitStat.isDirectory()) {
          gitHooksDir = join(dotGitPath, 'hooks');
        } else if (dotGitStat.isFile()) {
          const gitFileText = await readFile(dotGitPath, 'utf8');
          const m = gitFileText.match(/^gitdir:\s*(.+)$/im);
          if (m?.[1]) {
            const gitDir = resolve(cwd, m[1].trim());
            const commonDirFile = join(gitDir, 'commondir');
            const targetGitDir = existsSync(commonDirFile)
              ? resolve(gitDir, (await readFile(commonDirFile, 'utf8')).trim())
              : gitDir;
            if (existsSync(targetGitDir) && statSync(targetGitDir).isDirectory()) {
              gitHooksDir = join(targetGitDir, 'hooks');
            }
          }
        }
      } catch {
        gitHooksDir = null;
      }
    }

    if (gitHooksDir) {
      await mkdir(gitHooksDir, { recursive: true });
      const hookPath = join(gitHooksDir, 'pre-commit');
      const existing = existsSync(hookPath) ? await readFile(hookPath, 'utf8') : '#!/bin/sh\nset -e\n';
      if (!existing.includes(PRE_COMMIT_MARKER)) {
        const trailingExitMatch = existing.match(/(\r?\n[ \t]*exit[ \t]+0[ \t]*\r?\n?)$/);
        let nextHook: string;
        if (trailingExitMatch && trailingExitMatch.index !== undefined) {
          const before = existing.slice(0, trailingExitMatch.index);
          nextHook = `${before}\n${PRE_COMMIT_SNIPPET}${trailingExitMatch[1]}`;
        } else {
          nextHook = existing.endsWith('\n')
            ? `${existing}\n${PRE_COMMIT_SNIPPET}`
            : `${existing}\n\n${PRE_COMMIT_SNIPPET}`;
        }
        await writeFile(hookPath, nextHook, 'utf8');
        await chmod(hookPath, 0o755);
        updatedFiles.push(hookPath);
      }
    }
  }

  // 4. Wire GitHub Actions workflow when .github exists or CI isn't skipped
  if (!options.skipCi) {
    const ciPath = join(cwd, '.github', 'workflows', 'design-guard.yml');
    if (!existsSync(ciPath) || force) {
      await mkdir(dirname(ciPath), { recursive: true });
      await writeFile(ciPath, WORKFLOW_YAML, 'utf8');
      updatedFiles.push(ciPath);
    }
  }

  return { configPath, updatedFiles };
}
