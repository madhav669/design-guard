import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createEnvLLMProvider,
  isPresetName,
  loadConfig,
  PRESET_NAMES,
  type FrameworkId,
  type PresetName,
} from '@madhavsharmaofficial/design-guard-core';
import {
  createFullEngine,
  generateGuardedComponent,
  startMcpStdioServer,
} from '@madhavsharmaofficial/design-guard-mcp';
import { runSeamlessInit } from './init-wiring.js';
import { startLspServer } from './lsp.js';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const VALUE_FLAGS = new Set(['--framework', '--from', '--to', '--port', '--preset']);

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

function findPositionalArg(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (VALUE_FLAGS.has(arg)) {
      i += 1; // skip flag value
      continue;
    }
    if (arg.startsWith('-')) continue;
    return arg;
  }
  return undefined;
}

function printHelp(): void {
  console.log(`design-guard — Multi-framework Design System Governance & Migration CLI

Usage:
  design-guard init [--preset <default|shadcn|radix|mui|tailwind>] [--force] [--no-scripts] [--no-mcp] [--no-hooks] [--no-ci]
  design-guard check [path] [--framework <id>] [--json | --summary]
  design-guard migrate <file> --framework <id> [--from <ver>] [--to <ver>] [--write]
  design-guard lsp [--stdio]
  design-guard mcp
  design-guard ui [--port <number>]

Frameworks:
  react | nextjs | react-native | svelte | vue | swift | kotlin | flutter
`);
}

class BadRequestError extends Error {}

const MAX_BODY_BYTES = 1024 * 1024;

async function readJsonBody(req: import('node:http').IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new BadRequestError('Request body exceeds 1 MB limit');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new BadRequestError('Invalid JSON request body');
  }
}

/**
 * Starts the local HTTP server for the Design Guard Dashboard + Playground API.
 */
export async function startUiServer(rootDir: string, port = 4310): Promise<{ port: number; close: () => void }> {
  const config = await loadConfig(rootDir);
  const engine = createFullEngine(config);
  const llm = createEnvLLMProvider();

  const currentDir = fileURLToPath(new URL('.', import.meta.url));
  const dashboardDist = resolve(currentDir, '../../../apps/dashboard/dist');

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      if (url.pathname === '/api/registry' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            tokens: config.tokens,
            components: config.components,
            frameworks: engine.getAdapters().map((a) => ({
              id: a.id,
              displayName: a.displayName,
              extensions: a.extensions,
            })),
          })
        );
        return;
      }

      if (url.pathname === '/api/check' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await engine.checkContent(
          String(body.filePath ?? 'Component.tsx'),
          String(body.code ?? ''),
          body.framework as FrameworkId | undefined
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
        return;
      }

      if (url.pathname === '/api/migrate' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await engine.migrateContent(
          String(body.filePath ?? 'Component.tsx'),
          String(body.code ?? ''),
          {
            framework: (body.framework as FrameworkId) ?? 'react',
            fromVersion: body.fromVersion ? String(body.fromVersion) : undefined,
            toVersion: String(body.toVersion ?? 'latest'),
          },
          llm
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
        return;
      }

      if (url.pathname === '/api/generate' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await generateGuardedComponent({
          name: String(body.name ?? 'ActionCard'),
          framework: (body.framework as FrameworkId) ?? 'react',
          description: String(body.description ?? 'Interactive card component'),
          config,
          llm,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
        return;
      }

      // Serve built dashboard assets safely (preventing path traversal & symlink escape)
      if (existsSync(dashboardDist)) {
        const relPath = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
        const candidate = resolve(dashboardDist, relPath);
        const realDist = realpathSync(dashboardDist);
        const isWithinDist = candidate.startsWith(dashboardDist + sep);
        let safeCandidate = false;
        if (isWithinDist && existsSync(candidate)) {
          const realCandidate = realpathSync(candidate);
          safeCandidate =
            realCandidate.startsWith(realDist + sep) && statSync(realCandidate).isFile();
        }
        const targetFile = safeCandidate ? candidate : join(dashboardDist, 'index.html');
        const ext = extname(targetFile);
        const content = await readFile(targetFile);
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
        res.end(content);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found (dashboard not built yet)' }));
    } catch (err) {
      const status = err instanceof BadRequestError ? 400 : 500;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
  });

  await new Promise<void>((resolveListen) => {
    server.listen(port, '127.0.0.1', () => resolveListen());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  return {
    port: actualPort,
    close: () => server.close(),
  };
}

/**
 * Formats check results as a Markdown compliance scorecard for PRs and CI step summaries.
 */
export function formatCheckSummaryMarkdown(
  results: Array<{ framework: FrameworkId; diagnostics: Array<{ severity: string; ruleId: string; fix?: unknown }> }>
): string {
  const totalFiles = results.length;
  const cleanFiles = results.filter((r) => r.diagnostics.length === 0).length;
  let errors = 0;
  let warnings = 0;
  let fixable = 0;
  const ruleCounts = new Map<string, number>();

  for (const r of results) {
    for (const d of r.diagnostics) {
      if (d.severity === 'error') errors += 1;
      else if (d.severity === 'warning') warnings += 1;
      if (d.fix) fixable += 1;
      ruleCounts.set(d.ruleId, (ruleCounts.get(d.ruleId) ?? 0) + 1);
    }
  }

  const compliance = totalFiles === 0 ? 100 : Math.round((cleanFiles / totalFiles) * 100);
  const topRules = [...ruleCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([rule, count]) => `- \`${rule}\`: ${count}`)
    .join('\n');

  return [
    '### Design Guard Compliance Scorecard',
    '',
    '| Metric | Value |',
    '| --- | ---: |',
    `| Files Scanned | ${totalFiles} |`,
    `| Clean Files | ${cleanFiles} |`,
    `| Compliance Score | ${compliance}% |`,
    `| Errors | ${errors} |`,
    `| Warnings | ${warnings} |`,
    `| Auto-Fixable | ${fixable} |`,
    ...(topRules ? ['', '**Top Rules:**', topRules] : []),
  ].join('\n');
}

/**
 * Executes CLI commands and returns exit code.
 */
export async function runCli(argv: string[], cwd = process.cwd()): Promise<number> {
  const [command, ...rest] = argv;

  if (!command || command === '--help' || command === '-h') {
    printHelp();
    return 0;
  }

  if (command === 'init') {
    const presetFlag = parseFlag(rest, '--preset');
    let preset: PresetName | undefined;
    if (presetFlag !== undefined) {
      if (!isPresetName(presetFlag)) {
        console.error(
          `Unknown preset: ${presetFlag}. Expected one of: ${PRESET_NAMES.join(', ')}`
        );
        return 1;
      }
      preset = presetFlag;
    }
    const res = await runSeamlessInit(cwd, {
      force: rest.includes('--force'),
      preset,
      skipScripts: rest.includes('--no-scripts'),
      skipMcp: rest.includes('--no-mcp'),
      skipHook: rest.includes('--no-hooks'),
      skipCi: rest.includes('--no-ci'),
    });
    for (const file of res.updatedFiles) {
      console.log(`Configured ${file}`);
    }
    return 0;
  }

  const config = await loadConfig(cwd);

  if (command === 'lsp') {
    await startLspServer(cwd, { config });
    return 0;
  }

  if (command === 'mcp') {
    await startMcpStdioServer(config);
    return 0;
  }

  if (command === 'ui') {
    const portStr = parseFlag(rest, '--port');
    const port = portStr ? Number.parseInt(portStr, 10) : 4310;
    const srv = await startUiServer(cwd, port);
    console.log(`Design Guard Dashboard running at http://127.0.0.1:${srv.port}`);
    return 0;
  }

  const engine = createFullEngine(config);

  if (command === 'check') {
    const targetPath = resolve(cwd, findPositionalArg(rest) ?? '.');
    const framework = parseFlag(rest, '--framework') as FrameworkId | undefined;
    const asJson = rest.includes('--json');
    const asSummary = rest.includes('--summary');

    const info = statSync(targetPath);
    const results = info.isFile()
      ? [await engine.checkContent(targetPath, await readFile(targetPath, 'utf8'), framework)].filter(
          (r): r is NonNullable<typeof r> => r !== null
        )
      : await engine.checkDirectory(targetPath, framework);

    if (asJson) {
      console.log(JSON.stringify(results, null, 2));
    } else if (asSummary) {
      console.log(formatCheckSummaryMarkdown(results));
    } else {
      for (const fileRes of results) {
        if (fileRes.diagnostics.length === 0) continue;
        console.log(`\n${fileRes.filePath} (${fileRes.framework})`);
        for (const d of fileRes.diagnostics) {
          console.log(
            `  ${d.severity.toUpperCase()} [${d.ruleId}] L${d.span.line}:${d.span.column} — ${d.message}`
          );
        }
      }
    }

    const errorCount = results.reduce(
      (sum, r) => sum + r.diagnostics.filter((d) => d.severity === 'error').length,
      0
    );
    return errorCount > 0 ? 1 : 0;
  }

  if (command === 'migrate') {
    const fileArg = findPositionalArg(rest);
    if (!fileArg) {
      console.error('Error: migrate requires a <file> path');
      return 1;
    }
    const targetPath = resolve(cwd, fileArg);
    const content = await readFile(targetPath, 'utf8');
    const framework = (parseFlag(rest, '--framework') as FrameworkId | undefined) ??
      engine.resolveAdapter(targetPath, content)?.id;

    if (!framework) {
      console.error(`Error: could not infer framework for ${fileArg}; pass --framework <id>`);
      return 1;
    }

    const toVersion = parseFlag(rest, '--to') ?? 'latest';
    const fromVersion = parseFlag(rest, '--from');
    const write = rest.includes('--write');

    const res = await engine.migrateContent(
      targetPath,
      content,
      { framework, fromVersion, toVersion },
      createEnvLLMProvider()
    );

    if (!res) {
      console.error(`No adapter registered for ${framework}`);
      return 1;
    }

    if (write && res.appliedPatches.length > 0) {
      await writeFile(targetPath, res.updatedContent, 'utf8');
      console.log(`Applied ${res.appliedPatches.length} patch(es) to ${targetPath}`);
    } else {
      console.log(res.updatedContent);
    }
    return 0;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  return 1;
}
