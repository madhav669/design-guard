import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DesignGuardEngine } from '@madhavsharmaofficial/design-guard-core';
import { VueAdapter } from './index.js';

describe('VueAdapter', () => {
  it('flags missing v-for :key, missing alt, and migrates .sync + style hex tokens', async () => {
    const engine = new DesignGuardEngine().registerAdapter(VueAdapter);
    const vueCode = `
<template>
  <div>
    <Modal :title.sync="pageTitle" />
    <li v-for="item in items">{{ item }}</li>
    <img src="/banner.png" />
    <button>Submit</button>
  </div>
</template>

<style scoped>
div {
  color: #3b82f6;
}
</style>
`;
    const mig = await engine.migrateContent('Panel.vue', vueCode, {
      framework: 'vue',
      fromVersion: '2',
      toVersion: '3',
    });
    assert.ok(mig);
    const ids = mig.diagnostics.map((d) => d.ruleId);
    assert.ok(ids.includes('vue/require-v-for-key'));
    assert.ok(ids.includes('a11y/img-alt'));
    assert.ok(ids.includes('ds/no-raw-element'));
    assert.ok(ids.includes('vue/no-deprecated-sync-modifier'));
    assert.ok(ids.includes('token/no-hardcoded-color'));

    assert.ok(mig.updatedContent.includes('v-model:title="pageTitle"'));
    assert.ok(mig.updatedContent.includes('var(--dg-color-primary-500)'));
  });

  it('returns structured vue/parse-error on malformed SFC instead of throwing', async () => {
    const engine = new DesignGuardEngine().registerAdapter(VueAdapter);
    const broken = await engine.checkContent('Broken.vue', '<template><div>unclosed</template>');
    assert.ok(broken);
    assert.ok(broken.diagnostics.some((d) => d.ruleId === 'vue/parse-error'));
  });

  it('produces zero false positives on compliant Vue 3 SFCs', async () => {
    const engine = new DesignGuardEngine().registerAdapter(VueAdapter);
    const cleanVue = `
<template>
  <div>
    <Modal v-model:title="pageTitle" />
    <ul>
      <li v-for="item in items" :key="item.id">{{ item.label }}</li>
    </ul>
    <img src="/banner.png" alt="Banner" />
    <Button variant="primary">Submit</Button>
  </div>
</template>

<style scoped>
div {
  color: var(--dg-color-primary-500);
}
</style>
`;
    const res = await engine.checkContent('Clean.vue', cleanVue);
    assert.ok(res);
    assert.equal(res.diagnostics.length, 0);
  });

  it('preserves nested quotes and unquoted expressions inside .sync when migrating to v-model', async () => {
    const engine = new DesignGuardEngine().registerAdapter(VueAdapter);
    const mig = await engine.migrateContent(
      'NestedSync.vue',
      `<template><Modal :title.sync="fn('arg')" :count.sync=total /></template>`,
      { framework: 'vue', fromVersion: '2', toVersion: '3' }
    );
    assert.ok(mig);
    assert.ok(mig.updatedContent.includes(`v-model:title="fn('arg')"`));
    assert.ok(mig.updatedContent.includes(`v-model:count="total"`));
  });
});
