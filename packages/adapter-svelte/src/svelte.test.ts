import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DesignGuardEngine } from '@madhavsharmaofficial/design-guard-core';
import { SvelteAdapter } from './index.js';

describe('SvelteAdapter', () => {
  it('flags raw elements, missing alt, style hex tokens, and migrates Svelte 3/4 to Svelte 5 Runes', async () => {
    const engine = new DesignGuardEngine().registerAdapter(SvelteAdapter);
    const svelteCode = `
<script>
  export let count = 0;
  $: doubled = count * 2;
</script>

<button on:click={() => count++}>Count: {doubled}</button>
<img src="/logo.png" />

<style>
  button {
    background: #3b82f6;
  }
</style>
`;
    const check = await engine.checkContent('Counter.svelte', svelteCode);
    assert.ok(check);
    const ids = check.diagnostics.map((d) => d.ruleId);
    assert.ok(ids.includes('ds/no-raw-element'));
    assert.ok(ids.includes('a11y/img-alt'));
    assert.ok(ids.includes('token/no-hardcoded-color'));
    assert.ok(ids.includes('svelte/no-legacy-export-let'));
    assert.ok(ids.includes('svelte/no-legacy-reactive-label'));

    const mig = await engine.migrateContent('Counter.svelte', svelteCode, {
      framework: 'svelte',
      fromVersion: '3',
      toVersion: '5',
    });
    assert.ok(mig);
    assert.ok(mig.updatedContent.includes('let { count = 0 } = $props();'));
    assert.ok(mig.updatedContent.includes('const doubled = $derived(count * 2);'));
    assert.ok(mig.updatedContent.includes('var(--dg-color-primary-500)'));
  });

  it('migrates TypeScript export let with type annotations and handles parse errors gracefully', async () => {
    const engine = new DesignGuardEngine().registerAdapter(SvelteAdapter);
    const tsSvelte = `<script lang="ts">export let count: number = 0;</script><p>{count}</p>`;
    const mig = await engine.migrateContent('Typed.svelte', tsSvelte, {
      framework: 'svelte',
      toVersion: '5',
    });
    assert.ok(mig);
    assert.ok(mig.updatedContent.includes('let { count = 0 }: { count?: number } = $props();'));

    const broken = await engine.checkContent('Broken.svelte', '<div><span>unclosed');
    assert.ok(broken);
    assert.ok(broken.diagnostics.some((d) => d.ruleId === 'svelte/parse-error'));
  });

  it('flags side-effect and multi-step $: blocks for human review instead of guessing $derived', async () => {
    const engine = new DesignGuardEngine().registerAdapter(SvelteAdapter);
    const mixedSvelte = `
<script>
  export let open = false;
  export let count = 1;
  let doubled = 0;
  $: pure = count * 2;
  $: if (open) loadData();
  $: {
    const step = count + 1;
    doubled = step * 2;
  }
</script>
<p>{pure} {doubled}</p>
`;
    const check = await engine.checkContent('Mixed.svelte', mixedSvelte);
    assert.ok(check);
    const reactiveDiags = check.diagnostics.filter(
      (d) => d.ruleId === 'svelte/no-legacy-reactive-label'
    );
    assert.equal(reactiveDiags.length, 3);

    const derivedDiag = reactiveDiags.find((d) => d.message.includes('$derived(...)'));
    assert.ok(derivedDiag?.fix);
    assert.equal(derivedDiag.severity, 'info');

    const effectDiag = reactiveDiags.find((d) => d.message.includes('side-effect'));
    assert.ok(effectDiag);
    assert.equal(effectDiag.severity, 'warning');
    assert.equal(effectDiag.fix, undefined);

    const derivedByDiag = reactiveDiags.find((d) => d.message.includes('$derived.by'));
    assert.ok(derivedByDiag);
    assert.equal(derivedByDiag.severity, 'warning');
    assert.equal(derivedByDiag.fix, undefined);

    const mig = await engine.migrateContent('Mixed.svelte', mixedSvelte, {
      framework: 'svelte',
      fromVersion: '4',
      toVersion: '5',
    });
    assert.ok(mig);
    assert.ok(mig.updatedContent.includes('const pure = $derived(count * 2);'));
    // Side-effect and multi-step blocks must NOT be auto-rewritten into $derived
    assert.ok(mig.updatedContent.includes('$: if (open) loadData();'));
    assert.ok(mig.updatedContent.includes('doubled = step * 2;'));
  });

  it('produces zero false positives on compliant Svelte 5 Rune components', async () => {
    const engine = new DesignGuardEngine().registerAdapter(SvelteAdapter);
    const cleanSvelte = `
<script lang="ts">
  let { count = 0 }: { count?: number } = $props();
  const doubled = $derived(count * 2);
</script>

<Button variant="primary" onclick={() => count++}>Count: {doubled}</Button>
<img src="/logo.png" alt="Brand logo" />

<style>
  .box {
    background: var(--dg-color-primary-500);
  }
</style>
`;
    const res = await engine.checkContent('Clean.svelte', cleanSvelte);
    assert.ok(res);
    assert.equal(res.diagnostics.length, 0);
  });
});
