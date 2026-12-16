import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli, startUiServer } from './index.js';

describe('design-guard CLI', () => {
  it('runs init, check, and migrate --write on a temporary project', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dg-cli-'));
    try {
      const initCode = await runCli(['init'], dir);
      assert.equal(initCode, 0);

      const svelteFile = join(dir, 'App.svelte');
      await writeFile(
        svelteFile,
        '<script>export let count = 0;</script><img src="/x.png" />',
        'utf8'
      );

      // img without alt is an error -> exit code 1
      const checkCode = await runCli(['check', svelteFile, '--json'], dir);
      assert.equal(checkCode, 1);

      const migCode = await runCli(
        ['migrate', svelteFile, '--framework', 'svelte', '--to', '5', '--write'],
        dir
      );
      assert.equal(migCode, 0);

      const updated = await readFile(svelteFile, 'utf8');
      assert.ok(updated.includes('let { count = 0 } = $props();'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('auto-wires package.json scripts, .mcp.json, git pre-commit hook, and CI workflow on init', async () => {
    const { mkdir } = await import('node:fs/promises');
    const dir = await mkdtemp(join(tmpdir(), 'dg-init-wire-'));
    try {
      await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'sample-app', scripts: { test: 'echo ok' } }), 'utf8');
      await mkdir(join(dir, '.git'), { recursive: true });

      const code = await runCli(['init'], dir);
      assert.equal(code, 0);

      const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as {
        scripts: Record<string, string>;
      };
      assert.equal(pkg.scripts['lint:ds'], 'design-guard check .');
      assert.equal(pkg.scripts['ui:guard'], 'design-guard ui');
      assert.equal(pkg.scripts.test, 'echo ok');

      const mcp = JSON.parse(await readFile(join(dir, '.mcp.json'), 'utf8')) as {
        mcpServers: Record<string, { command: string; args: string[] }>;
      };
      assert.deepEqual(mcp.mcpServers['design-guard'], {
        command: 'npx',
        args: ['-y', '@madhavsharmaofficial/design-guard-mcp'],
      });

      const hook = await readFile(join(dir, '.git', 'hooks', 'pre-commit'), 'utf8');
      assert.ok(hook.includes('design-guard check .'));

      const workflow = await readFile(join(dir, '.github', 'workflows', 'design-guard.yml'), 'utf8');
      assert.ok(workflow.includes('npx --no-install design-guard check .'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('formats Markdown compliance scorecard via --summary and formatCheckSummaryMarkdown', async () => {
    const { formatCheckSummaryMarkdown } = await import('./index.js');
    const md = formatCheckSummaryMarkdown([
      { framework: 'react', diagnostics: [] },
      {
        framework: 'react',
        diagnostics: [
          { severity: 'error', ruleId: 'a11y/img-alt' },
          { severity: 'warning', ruleId: 'tailwind/no-arbitrary-value', fix: { start: 0, end: 1 } },
        ],
      },
    ]);
    assert.ok(md.includes('Design Guard Compliance Scorecard'));
    assert.ok(md.includes('| Files Scanned | 2 |'));
    assert.ok(md.includes('| Compliance Score | 50% |'));
    assert.ok(md.includes('| Auto-Fixable | 1 |'));
    assert.ok(md.includes('`a11y/img-alt`: 1'));
  });

  it('serves LSP initialize, publishDiagnostics, and quickfix codeAction over stdio streams', async () => {
    const { PassThrough } = await import('node:stream');
    const { pathToFileURL } = await import('node:url');
    const { startLspServer } = await import('./lsp.js');

    const dir = await mkdtemp(join(tmpdir(), 'dg-lsp-'));
    const input = new PassThrough();
    const output = new PassThrough();
    const received: Array<Record<string, unknown>> = [];
    let outBuf = Buffer.alloc(0);

    output.on('data', (chunk: Buffer) => {
      outBuf = Buffer.concat([outBuf, chunk]);
      while (true) {
        const end = outBuf.indexOf('\r\n\r\n');
        if (end === -1) break;
        const m = /Content-Length:\s*(\d+)/i.exec(outBuf.subarray(0, end).toString('ascii'));
        if (!m) break;
        const len = Number.parseInt(m[1]!, 10);
        if (outBuf.length < end + 4 + len) break;
        received.push(JSON.parse(outBuf.subarray(end + 4, end + 4 + len).toString('utf8')) as Record<string, unknown>);
        outBuf = outBuf.subarray(end + 4 + len);
      }
    });

    const sendLsp = (payload: Record<string, unknown>): void => {
      const json = JSON.stringify(payload);
      input.write(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`);
    };

    const waitFor = async (pred: (msgs: Array<Record<string, unknown>>) => boolean): Promise<void> => {
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        if (pred(received)) return;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error('Timed out waiting for LSP response');
    };

    const srv = await startLspServer(dir, { input, output });
    try {
      sendLsp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
      await waitFor((msgs) => msgs.some((m) => m.id === 1));

      const uri = pathToFileURL(join(dir, 'Counter.svelte')).toString();
      sendLsp({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: {
          textDocument: {
            uri,
            languageId: 'svelte',
            version: 1,
            text: '<script>export let count = 0;</script><img src="/x.png" />',
          },
        },
      });
      await waitFor((msgs) => msgs.some((m) => m.method === 'textDocument/publishDiagnostics'));

      const pub = received.find((m) => m.method === 'textDocument/publishDiagnostics') as {
        params: { diagnostics: Array<Record<string, unknown>> };
      };
      assert.ok(pub.params.diagnostics.some((d) => d.code === 'a11y/img-alt'));
      const fixable = pub.params.diagnostics.find((d) => d.code === 'svelte/no-legacy-export-let');
      assert.ok(fixable);

      sendLsp({
        jsonrpc: '2.0',
        id: 2,
        method: 'textDocument/codeAction',
        params: {
          textDocument: { uri },
          range: fixable.range,
          context: { diagnostics: [fixable] },
        },
      });
      await waitFor((msgs) => msgs.some((m) => m.id === 2));
      const actionRes = received.find((m) => m.id === 2) as {
        result: Array<{ kind: string; edit: { changes: Record<string, Array<{ newText: string }>> } }>;
      };
      assert.equal(actionRes.result[0]?.kind, 'quickfix');
      assert.equal(actionRes.result[0]?.edit.changes[uri]?.[0]?.newText, 'let { count = 0 } = $props();');

      sendLsp({ jsonrpc: '2.0', method: 'textDocument/didClose', params: { textDocument: { uri } } });
      await waitFor((msgs) => msgs.filter((m) => m.method === 'textDocument/publishDiagnostics').length >= 2);
    } finally {
      srv.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('serves /api/registry, /api/check, /api/migrate, and /api/generate via startUiServer', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dg-ui-srv-'));
    const srv = await startUiServer(dir, 0);
    try {
      const base = `http://127.0.0.1:${srv.port}`;

      const regRes = await fetch(`${base}/api/registry`);
      assert.equal(regRes.status, 200);
      const reg = (await regRes.json()) as { frameworks: Array<{ id: string }> };
      assert.equal(reg.frameworks.length, 8);

      const checkRes = await fetch(`${base}/api/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filePath: 'Screen.kt',
          framework: 'kotlin',
          code: 'import androidx.compose.material.Button\n@Composable fun S() { Button(onClick = {}) {} }',
        }),
      });
      assert.equal(checkRes.status, 200);
      const checkJson = (await checkRes.json()) as { diagnostics: Array<{ ruleId: string }> };
      assert.ok(checkJson.diagnostics.some((d) => d.ruleId === 'compose/material2-to-material3'));

      const genRes = await fetch(`${base}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'HeroCard',
          framework: 'nextjs',
          description: 'Hero card',
        }),
      });
      assert.equal(genRes.status, 200);
      const genJson = (await genRes.json()) as { code: string };
      assert.ok(genJson.code.includes("'use client';"));

      // Invalid JSON should return 400, not 500
      const badJsonRes = await fetch(`${base}/api/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{bad json',
      });
      assert.equal(badJsonRes.status, 400);

      // Path traversal should not leak files outside dashboardDist
      const traversalRes = await fetch(`${base}/../../package.json`);
      assert.equal(traversalRes.status, 200);
      const traversalText = await traversalRes.text();
      assert.ok(!traversalText.includes('"design-guard-monorepo"'));
    } finally {
      srv.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('scans the 8-language polyglot fixture directory end-to-end', async () => {
    const { fileURLToPath } = await import('node:url');
    const polyglotDir = fileURLToPath(new URL('../../../fixtures/polyglot-app', import.meta.url));
    const { createFullEngine } = await import('@madhavsharmaofficial/design-guard-mcp');
    const engine = createFullEngine();
    const results = await engine.checkDirectory(polyglotDir);
    const frameworks = new Set(results.map((r) => r.framework));
    for (const expected of ['react', 'nextjs', 'react-native', 'svelte', 'vue', 'swift', 'kotlin', 'flutter']) {
      assert.ok(frameworks.has(expected as never), `Missing framework ${expected} in polyglot scan`);
    }
  });

  it('supports --preset on init and rejects unknown preset names', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dg-cli-preset-'));
    try {
      const badCode = await runCli(['init', '--preset', 'unknown-ui'], dir);
      assert.equal(badCode, 1);

      const okCode = await runCli(
        ['init', '--preset', 'mui', '--no-scripts', '--no-mcp', '--no-hooks', '--no-ci'],
        dir
      );
      assert.equal(okCode, 0);
      const cfg = JSON.parse(await readFile(join(dir, 'design-guard.config.json'), 'utf8')) as {
        preset?: string;
        components: Array<{ importPath?: { react?: string } }>;
      };
      assert.equal(cfg.preset, 'mui');
      assert.equal(cfg.components[0]?.importPath?.react, '@mui/material');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('handles flags before positional paths, null package.json, exit-0 pre-commit hooks, and incremental LSP changes', async () => {
    const { PassThrough } = await import('node:stream');
    const { pathToFileURL } = await import('node:url');
    const { runSeamlessInit } = await import('./init-wiring.js');
    const { startLspServer } = await import('./lsp.js');
    const dir = await mkdtemp(join(tmpdir(), 'dg-cli-fixes-'));
    try {
      // 1. --framework before positional arg on check & migrate
      await writeFile(join(dir, 'App.tsx'), 'export const App = () => <div />;', 'utf8');
      const checkCode = await runCli(['check', '--framework', 'react', 'App.tsx'], dir);
      assert.equal(checkCode, 0);

      // 2. package.json: null should not throw; hook with trailing exit 0 must still execute design-guard check
      await writeFile(join(dir, 'package.json'), 'null', 'utf8');
      await mkdir(join(dir, '.git', 'hooks'), { recursive: true });
      const hookPath = join(dir, '.git', 'hooks', 'pre-commit');
      await writeFile(hookPath, '#!/bin/sh\necho "ran_existing"\nexit 0\n', 'utf8');
      await runSeamlessInit(dir, { skipMcp: true, skipCi: true });
      const hookText = await readFile(hookPath, 'utf8');
      assert.ok(hookText.indexOf('design-guard') < hookText.indexOf('exit 0'));

      // Git worktree / submodule (.git as a file) must not throw ENOTDIR
      const wtDir = await mkdtemp(join(tmpdir(), 'dg-wt-'));
      try {
        await writeFile(join(wtDir, '.git'), 'gitdir: /nonexistent/.git/worktrees/wt\n', 'utf8');
        await runSeamlessInit(wtDir, { skipScripts: true, skipMcp: true, skipCi: true });
      } finally {
        await rm(wtDir, { recursive: true, force: true });
      }

      // 3. Incremental LSP didChange updates the document sequentially
      const input = new PassThrough();
      const output = new PassThrough();
      const received: Array<Record<string, unknown>> = [];
      let outBuf = Buffer.alloc(0);
      output.on('data', (chunk: Buffer) => {
        outBuf = Buffer.concat([outBuf, chunk]);
        while (true) {
          const end = outBuf.indexOf('\r\n\r\n');
          if (end === -1) break;
          const m = /Content-Length:\s*(\d+)/i.exec(outBuf.subarray(0, end).toString('ascii'));
          if (!m) break;
          const len = Number.parseInt(m[1]!, 10);
          if (outBuf.length < end + 4 + len) break;
          received.push(JSON.parse(outBuf.subarray(end + 4, end + 4 + len).toString('utf8')) as Record<string, unknown>);
          outBuf = outBuf.subarray(end + 4 + len);
        }
      });
      const sendLsp = (payload: Record<string, unknown>): void => {
        const json = JSON.stringify(payload);
        input.write(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`);
      };
      const srv = await startLspServer(dir, { input, output });
      try {
        const uri = pathToFileURL(join(dir, 'App.tsx')).toString();
        sendLsp({
          jsonrpc: '2.0',
          method: 'textDocument/didOpen',
          params: { textDocument: { uri, version: 1, text: 'export const A = () => <div />;' } },
        });
        sendLsp({
          jsonrpc: '2.0',
          method: 'textDocument/didChange',
          params: {
            textDocument: { uri, version: 2 },
            contentChanges: [
              {
                range: { start: { line: 0, character: 23 }, end: { line: 0, character: 30 } },
                text: '<button>Hi</button>;',
              },
            ],
          },
        });
        const deadline = Date.now() + 3000;
        while (
          Date.now() < deadline &&
          received.filter((m) => m.method === 'textDocument/publishDiagnostics').length < 2
        ) {
          await new Promise((r) => setTimeout(r, 20));
        }
        const diagsList = received.filter((m) => m.method === 'textDocument/publishDiagnostics');
        const secondPub = diagsList[1] as { params: { diagnostics: Array<{ code: string }> } };
        assert.ok(secondPub.params.diagnostics.some((d) => d.code === 'ds/no-raw-element'));
      } finally {
        srv.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
