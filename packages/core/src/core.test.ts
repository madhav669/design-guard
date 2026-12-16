import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_TOKENS,
  DesignGuardEngine,
  applyPatches,
  createDefaultConfig,
  loadConfig,
  matchColorToken,
  matchSpacingToken,
  normalizeHexColor,
  offsetToSpan,
  writeDefaultConfig,
  type FrameworkAdapter,
} from './index.js';

describe('@madhavsharmaofficial/design-guard-core tokens', () => {
  it('normalizes 3-digit and 6-digit hex colors', () => {
    assert.equal(normalizeHexColor('#FFF'), '#ffffff');
    assert.equal(normalizeHexColor(' #3B82F6 '), '#3b82f6');
    assert.equal(normalizeHexColor('rgb(0,0,0)'), null);
    assert.equal(normalizeHexColor('#12'), null);
  });

  it('matches color and spacing tokens across units', () => {
    assert.equal(matchColorToken('#fff', DEFAULT_TOKENS), 'surface-0');
    assert.equal(matchColorToken('#3B82F6', DEFAULT_TOKENS), 'primary-500');
    assert.equal(matchColorToken('#123456', DEFAULT_TOKENS), null);

    assert.equal(matchSpacingToken('16px', DEFAULT_TOKENS), '4');
    assert.equal(matchSpacingToken('16dp', DEFAULT_TOKENS), '4');
    assert.equal(matchSpacingToken('16pt', DEFAULT_TOKENS), '4');
    assert.equal(matchSpacingToken('999px', DEFAULT_TOKENS), null);
  });
});

describe('@madhavsharmaofficial/design-guard-core patcher', () => {
  it('computes accurate 1-based line and column spans', () => {
    const src = 'line1\n  line2\nline3';
    const span = offsetToSpan(src, 8, 13);
    assert.deepEqual(span, { start: 8, end: 13, line: 2, column: 3 });
  });

  it('applies multiple non-overlapping patches safely from end to start', () => {
    const src = 'const a = 1; const b = 2;';
    const { updatedContent, applied, skipped } = applyPatches(src, [
      { start: 6, end: 7, replacement: 'alpha', description: 'rename a' },
      { start: 19, end: 20, replacement: 'beta', description: 'rename b' },
    ]);
    assert.equal(updatedContent, 'const alpha = 1; const beta = 2;');
    assert.equal(applied.length, 2);
    assert.equal(skipped.length, 0);
  });

  it('skips overlapping and out-of-bounds patches without corrupting source', () => {
    const src = 'hello world';
    const { updatedContent, applied, skipped } = applyPatches(src, [
      { start: 0, end: 5, replacement: 'hi', description: 'first' },
      { start: 3, end: 8, replacement: 'bad', description: 'overlap' },
      { start: -1, end: 2, replacement: 'x', description: 'oob' },
    ]);
    assert.equal(updatedContent, 'hi world');
    assert.equal(applied.length, 1);
    assert.equal(skipped.length, 2);
  });
});

describe('@madhavsharmaofficial/design-guard-core config and engine', () => {
  it('loads defaults when config file is missing and merges partial config', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dg-core-'));
    try {
      const fallback = await loadConfig(dir);
      assert.ok(fallback.tokens.colors['primary-500']);

      await writeDefaultConfig(dir);
      await assert.rejects(() => writeDefaultConfig(dir, false));

      await writeFile(
        join(dir, 'design-guard.config.json'),
        JSON.stringify({
          tokens: { colors: { 'brand-custom': '#112233' } },
          disabledRules: ['rule-disabled'],
        }),
        'utf8'
      );

      const merged = await loadConfig(dir);
      assert.equal(merged.tokens.colors['brand-custom'], '#112233');
      assert.equal(merged.tokens.colors['primary-500'], '#3b82f6');
      assert.deepEqual(merged.disabledRules, ['rule-disabled']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('filters disabled rules, applies severity overrides, and respects ignorePaths', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dg-engine-'));
    try {
      await mkdir(join(dir, 'node_modules'), { recursive: true });
      await writeFile(join(dir, 'node_modules', 'ignored.tsx'), 'const x = 1;', 'utf8');
      await writeFile(join(dir, 'App.tsx'), 'const x = 1;', 'utf8');

      const config = createDefaultConfig();
      config.disabledRules = ['rule-off'];
      config.severityOverrides = { 'rule-warn': 'error' };

      const mockAdapter: FrameworkAdapter = {
        id: 'react',
        displayName: 'React',
        extensions: ['.tsx'],
        supports: (fp) => fp.endsWith('.tsx'),
        async check(ctx) {
          return [
            {
              ruleId: 'rule-off',
              category: 'design-token',
              severity: 'warning',
              framework: 'react',
              filePath: ctx.filePath,
              message: 'should be filtered',
              span: { start: 0, end: 1, line: 1, column: 1 },
            },
            {
              ruleId: 'rule-warn',
              category: 'accessibility',
              severity: 'warning',
              framework: 'react',
              filePath: ctx.filePath,
              message: 'upgraded to error',
              span: { start: 0, end: 1, line: 1, column: 1 },
            },
          ];
        },
        async migrate() {
          return { patches: [], diagnostics: [], usedLlmFallback: false };
        },
      };

      const engine = new DesignGuardEngine(config).registerAdapter(mockAdapter);
      const results = await engine.checkDirectory(dir);
      assert.equal(results.length, 1);
      assert.equal(results[0].diagnostics.length, 1);
      assert.equal(results[0].diagnostics[0].ruleId, 'rule-warn');
      assert.equal(results[0].diagnostics[0].severity, 'error');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('auto-discovers W3C DTCG tokens, Tailwind v4 @theme CSS vars, and local components', async () => {
    const { mkdir } = await import('node:fs/promises');
    const { writeDefaultConfig, loadConfig } = await import('./config.js');
    const dir = await mkdtemp(join(tmpdir(), 'dg-discover-'));
    try {
      await writeFile(
        join(dir, 'tokens.json'),
        JSON.stringify({
          color: { brand: { $value: '#0ea5e9', $type: 'color' } },
          spacing: { section: { $value: '2rem', $type: 'dimension' } },
        }),
        'utf8'
      );
      await mkdir(join(dir, 'src', 'components'), { recursive: true });
      await writeFile(
        join(dir, 'src', 'app.css'),
        '@import "tailwindcss";\n@theme {\n  --color-accent: #f43f5e;\n  --radius-card: 12px;\n}\n',
        'utf8'
      );
      await writeFile(
        join(dir, 'src', 'components', 'ActionCard.tsx'),
        'export function ActionCard() { return null; }',
        'utf8'
      );

      await writeDefaultConfig(dir);
      const cfg = await loadConfig(dir);
      assert.equal(cfg.tokens.colors['brand'], '#0ea5e9');
      assert.equal(cfg.tokens.colors['accent'], '#f43f5e');
      assert.equal(cfg.tokens.spacing['section'], '2rem');
      assert.equal(cfg.tokens.radii['card'], '12px');
      assert.ok(cfg.components.some((c) => c.name === 'ActionCard'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('handles malformed config JSON, overwrite guards, and unsupported file extensions safely', async () => {
    const { writeDefaultConfig, loadConfig, CONFIG_FILENAME } = await import('./config.js');
    const dir = await mkdtemp(join(tmpdir(), 'dg-edge-'));
    try {
      await writeDefaultConfig(dir);
      await assert.rejects(() => writeDefaultConfig(dir, false), /already exists/);
      await writeDefaultConfig(dir, true);

      await writeFile(join(dir, CONFIG_FILENAME), '{ invalid json', 'utf8');
      await assert.rejects(() => loadConfig(dir));

      const engine = new DesignGuardEngine();
      const unsupported = await engine.checkContent('notes.md', '# Hello');
      assert.equal(unsupported, null);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('auto-detects and loads built-in shadcn, radix, mui, and tailwind presets', async () => {
    const { writeDefaultConfig, loadConfig } = await import('./config.js');
    const { detectProjectPreset, getPreset } = await import('./presets.js');
    const dir = await mkdtemp(join(tmpdir(), 'dg-presets-'));
    try {
      // 1. components.json -> shadcn
      await writeFile(join(dir, 'components.json'), '{"style":"new-york"}', 'utf8');
      assert.equal(await detectProjectPreset(dir), 'shadcn');
      await writeDefaultConfig(dir);
      const shadcnCfg = await loadConfig(dir);
      assert.equal(shadcnCfg.preset, 'shadcn');
      assert.equal(shadcnCfg.components[0]?.importPath?.react, '@/components/ui/button');

      // 2. Pure tailwind preset disables raw-element wrapper requirements
      const tw = getPreset('tailwind');
      assert.equal(tw.components.length, 0);
      assert.equal(getPreset('mui').components[0]?.importPath?.react, '@mui/material');
      assert.equal(getPreset('radix').components[0]?.importPath?.react, '@radix-ui/themes');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('handles 4/8-digit hex colors, null tokens, rem/em spacing, multi-dir discovery, and unreadable files', async () => {
    const { chmod, mkdir } = await import('node:fs/promises');
    const { normalizeHexColor, matchColorToken, matchSpacingToken } = await import('./tokens.js');
    const { discoverProjectDesignSystem } = await import('./discovery.js');
    const { loadConfig, CONFIG_FILENAME } = await import('./config.js');

    assert.equal(normalizeHexColor('#ffffff00'), '#ffffff00');
    assert.equal(normalizeHexColor('#3b82f6ff'), '#3b82f6');
    assert.equal(normalizeHexColor('#fff8'), '#ffffff88');
    assert.equal(matchColorToken('#3b82f6', null), null);
    assert.equal(matchSpacingToken('2.0rem', { colors: {}, spacing: { lg: '2rem' }, radii: {}, typography: {} }), 'lg');
    assert.equal(matchSpacingToken('2px', { colors: {}, spacing: { lg: '2rem' }, radii: {}, typography: {} }), null);

    const dir = await mkdtemp(join(tmpdir(), 'dg-resilience-'));
    try {
      await writeFile(join(dir, CONFIG_FILENAME), 'null', 'utf8');
      await assert.rejects(() => loadConfig(dir), /expected a JSON object/);

      await writeFile(join(dir, 'app.css'), ':root { --color-a: #111111 --color-b: #222222; }', 'utf8');
      await mkdir(join(dir, 'components'), { recursive: true });
      await mkdir(join(dir, 'src', 'ui'), { recursive: true });
      await writeFile(join(dir, 'components', 'Hero.tsx'), 'export function Hero() {}', 'utf8');
      await writeFile(join(dir, 'src', 'ui', 'Pill.tsx'), 'export function Pill() {}', 'utf8');
      const disc = await discoverProjectDesignSystem(dir);
      assert.equal(disc.tokens.colors?.['a'], '#111111');
      assert.equal(disc.tokens.colors?.['b'], '#222222');
      assert.ok(disc.components.some((c) => c.name === 'Hero'));
      assert.ok(disc.components.some((c) => c.name === 'Pill'));

      await writeFile(join(dir, 'Locked.tsx'), 'export const X = 1;', 'utf8');
      await chmod(join(dir, 'Locked.tsx'), 0o000);
      const engine = new DesignGuardEngine().registerAdapter({
        id: 'react',
        displayName: 'React',
        extensions: ['.tsx'],
        supports: (p) => p.endsWith('.tsx'),
        async check() {
          return [];
        },
        async migrate() {
          return { patches: [], diagnostics: [], usedLlmFallback: false };
        },
      });
      const res = await engine.checkDirectory(dir);
      const lockedRes = res.find((r) => r.filePath.endsWith('Locked.tsx'));
      assert.ok(lockedRes);
      assert.equal(lockedRes.diagnostics[0]?.ruleId, 'core/file-read-error');
    } finally {
      await chmod(join(dir, 'Locked.tsx'), 0o644).catch(() => {});
      await rm(dir, { recursive: true, force: true });
    }
  });
});
