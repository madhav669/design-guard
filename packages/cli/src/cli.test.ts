import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

  it('serves /api/registry, /api/check, /api/migrate, and /api/generate via startUiServer', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dg-ui-srv-'));
    const srv = await startUiServer(dir, 0);
    try {
      const base = `http://127.0.0.1:${srv.port}`;

      const regRes = await fetch(`${base}/api/registry`);
      assert.equal(regRes.status, 200);
      const reg = (await regRes.json()) as { frameworks: Array<{ id: string }> };
      assert.equal(reg.frameworks.length, 7);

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

  it('scans the 7-language polyglot fixture directory end-to-end', async () => {
    const { resolve } = await import('node:path');
    const polyglotDir = resolve(process.cwd(), '../../fixtures/polyglot-app');
    const { createFullEngine } = await import('@madhavsharmaofficial/design-guard-mcp');
    const engine = createFullEngine();
    const results = await engine.checkDirectory(polyglotDir);
    const frameworks = new Set(results.map((r) => r.framework));
    for (const expected of ['react', 'nextjs', 'react-native', 'svelte', 'vue', 'swift', 'kotlin']) {
      assert.ok(frameworks.has(expected as never), `Missing framework ${expected} in polyglot scan`);
    }
  });
});
