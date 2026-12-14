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
});
