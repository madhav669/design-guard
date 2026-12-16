import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DesignGuardEngine } from '@madhavsharmaofficial/design-guard-core';
import {
  NextjsAdapter,
  ReactAdapter,
  ReactNativeAdapter,
} from './index.js';

function createEngine(): DesignGuardEngine {
  return new DesignGuardEngine()
    .registerAdapter(NextjsAdapter)
    .registerAdapter(ReactNativeAdapter)
    .registerAdapter(ReactAdapter);
}

describe('ReactAdapter', () => {
  it('flags raw elements, missing alt, hardcoded colors, and migrates deprecated DS props', async () => {
    const engine = createEngine();
    const code = `
import React from 'react';
export function Card() {
  return (
    <div style={{ color: '#3b82f6', padding: '16px' }}>
      <img src="/a.png" />
      <Button isDisabled variant="primary">Save</Button>
      <button>Raw</button>
    </div>
  );
}`;
    const res = await engine.checkContent('Card.tsx', code, 'react');
    assert.ok(res);
    const ids = res.diagnostics.map((d) => d.ruleId);
    assert.ok(ids.includes('token/no-hardcoded-color'));
    assert.ok(ids.includes('token/no-hardcoded-spacing'));
    assert.ok(ids.includes('a11y/img-alt'));
    assert.ok(ids.includes('ds/deprecated-prop'));
    assert.ok(ids.includes('ds/no-raw-element'));

    const mig = await engine.migrateContent('Card.tsx', code, {
      framework: 'react',
      toVersion: '19',
    });
    assert.ok(mig);
    assert.ok(mig.updatedContent.includes('disabled'));
    assert.ok(!mig.updatedContent.includes('isDisabled'));
    assert.ok(mig.updatedContent.includes('var(--dg-color-primary-500)'));
  });

  it('flags and auto-fixes Tailwind arbitrary values in className', async () => {
    const engine = createEngine();
    const code = `
export function Banner() {
  return <div className="bg-[#3b82f6] p-[16px] rounded-[8px]">Hi</div>;
}`;
    const check = await engine.checkContent('Banner.tsx', code, 'react');
    assert.ok(check);
    const twDiags = check.diagnostics.filter((d) => d.ruleId === 'tailwind/no-arbitrary-value');
    assert.equal(twDiags.length, 3);

    const mig = await engine.migrateContent('Banner.tsx', code, {
      framework: 'react',
      toVersion: '19',
    });
    assert.ok(mig);
    assert.ok(mig.updatedContent.includes('className="bg-primary-500 p-4 rounded-md"'));
  });

  it('flags non-semantic clickable div/span unless an explicit ARIA role is present', async () => {
    const engine = createEngine();
    const code = `
export function Actions() {
  return (
    <div>
      <div onClick={() => {}}>Bad</div>
      <div role="button" tabIndex={0} onClick={() => {}}>Allowed</div>
    </div>
  );
}`;
    const res = await engine.checkContent('Actions.tsx', code, 'react');
    assert.ok(res);
    const clickableDiags = res.diagnostics.filter((d) => d.ruleId === 'a11y/no-clickable-div');
    assert.equal(clickableDiags.length, 1);
  });

  it('flags hallucinated DS props and invalid variants when allowedProps/allowedVariants are configured', async () => {
    const { createDefaultConfig } = await import('@madhavsharmaofficial/design-guard-core');
    const cfg = createDefaultConfig();
    const btn = cfg.components.find((c) => c.name === 'Button');
    assert.ok(btn);
    btn.allowedProps = ['variant', 'disabled', 'onClick'];

    const engine = new DesignGuardEngine(cfg).registerAdapter(ReactAdapter);
    const res = await engine.checkContent(
      'Btn.tsx',
      '<Button variant="neon" magicGlow onClick={() => {}}>Go</Button>',
      'react'
    );
    assert.ok(res);
    const ids = res.diagnostics.map((d) => d.ruleId);
    assert.ok(ids.includes('ds/invalid-variant'));
    assert.ok(ids.includes('ds/no-unknown-prop'));
  });

  it('flags target=_blank without rel=noopener and allows decorative img alt=""', async () => {
    const engine = createEngine();
    const code = `
export function Links() {
  return (
    <div>
      <img src="/bg.png" alt="" />
      <a href="https://example.com" target="_blank">External</a>
    </div>
  );
}`;
    const res = await engine.checkContent('Links.tsx', code, 'react');
    assert.ok(res);
    const ids = res.diagnostics.map((d) => d.ruleId);
    assert.ok(!ids.includes('a11y/img-alt'));
    assert.ok(ids.includes('security/no-target-blank-without-noopener'));
  });

  it('produces zero false positives on real-world compliant React + Tailwind components', async () => {
    const engine = createEngine();
    const cleanCode = `
import { Button, Input, Text } from '@ds/ui';

export function CheckoutCard({ onClose }: { onClose: () => void }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg bg-slate-900 p-6">
      <img src="/badge.svg" alt="" />
      <Text variant="heading-md">Checkout</Text>
      <Input aria-label="Email address" type="email" placeholder="you@example.com" />
      <div role="button" tabIndex={0} onClick={onClose} onKeyDown={(e) => e.key === 'Enter' && onClose()}>
        Dismiss
      </div>
      <a href="https://docs.example.com" target="_blank" rel="noopener noreferrer">
        Docs
      </a>
      <Button variant="primary" disabled={false}>Pay now</Button>
    </section>
  );
}`;
    const res = await engine.checkContent('CheckoutCard.tsx', cleanCode, 'react');
    assert.ok(res);
    assert.equal(res.diagnostics.length, 0);
  });

  it('keeps React and Next.js migrations idempotent on a second pass', async () => {
    const engine = createEngine();
    const legacyReact = `
import { Button } from '@ds/ui';
export function SaveBtn() {
  return <Button isDisabled onPress={() => {}} variant="primary">Save</Button>;
}`;
    const first = await engine.migrateContent('SaveBtn.tsx', legacyReact, { framework: 'react', toVersion: '19' });
    assert.ok(first);
    assert.ok(first.appliedPatches.length >= 2);
    const second = await engine.migrateContent('SaveBtn.tsx', first.updatedContent, { framework: 'react', toVersion: '19' });
    assert.ok(second);
    assert.equal(second.appliedPatches.length, 0);
    assert.equal(second.updatedContent, first.updatedContent);
  });

  it('catches template-literal target="_blank" and checks aliased DS component imports', async () => {
    const engine = createEngine();
    const code = `
import { Button as DSButton } from '@ds/ui';
export function Tricky() {
  return (
    <div>
      <a href="https://example.com" target={\`_blank\`}>Ext</a>
      <DSButton isDisabled variant="primary">Save</DSButton>
    </div>
  );
}`;
    const res = await engine.checkContent('Tricky.tsx', code, 'react');
    assert.ok(res);
    const ids = res.diagnostics.map((d) => d.ruleId);
    assert.ok(ids.includes('security/no-target-blank-without-noopener'));
    assert.ok(ids.includes('ds/deprecated-prop'));
  });

  it('ignores hidden inputs, spread-prop DS primitives in components/ui, label-wrapped inputs, and next/og routes', async () => {
    const engine = createEngine();
    const formRes = await engine.checkContent(
      'app/login/page.tsx',
      `export function Form() {
        return (
          <form>
            <input type="hidden" name="csrf" value="abc" />
            <label>Email <input type="email" name="email" /></label>
          </form>
        );
      }`,
      'nextjs'
    );
    assert.ok(formRes);
    const formRules = formRes.diagnostics.map((d) => d.ruleId);
    assert.ok(!formRules.includes('a11y/input-label'));

    const uiInputRes = await engine.checkContent(
      'components/ui/input.tsx',
      `export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) { return <input {...props} />; }`,
      'react'
    );
    assert.ok(uiInputRes);
    assert.equal(uiInputRes.diagnostics.length, 0);

    const ogRes = await engine.checkContent(
      'app/api/og/route.tsx',
      `import { ImageResponse } from 'next/og';
       export async function GET() { return new ImageResponse(<div style={{ color: '#000' }}>Hi</div>); }`,
      'nextjs'
    );
    assert.ok(ogRes);
    assert.equal(ogRes.diagnostics.length, 0);
  });
});

describe('NextjsAdapter', () => {
  it('detects unsafe SSR browser globals and ignores safe typeof/useEffect usage', async () => {
    const engine = createEngine();
    const unsafeCode = `
import Link from 'next/link';
export default function Page() {
  const w = window.innerWidth;
  return <img src="/hero.png" alt="Hero" />;
}`;
    const res = await engine.checkContent('app/page.tsx', unsafeCode, 'nextjs');
    assert.ok(res);
    assert.ok(res.diagnostics.some((d) => d.ruleId === 'next/ssr-browser-global'));
    assert.ok(res.diagnostics.some((d) => d.ruleId === 'next/no-img-element'));

    const safeCode = `
import { useEffect } from 'react';
export default function SafePage() {
  const isBrowser = typeof window !== 'undefined';
  useEffect(() => {
    console.log(window.location.href);
  }, []);
  return <div>{String(isBrowser)}</div>;
}`;
    const safeRes = await engine.checkContent('app/safe/page.tsx', safeCode, 'nextjs');
    assert.ok(safeRes);
    assert.ok(!safeRes.diagnostics.some((d) => d.ruleId === 'next/ssr-browser-global'));
  });

  it('migrates next/legacy/image, adds use client, and awaits cookies() for Next 16', async () => {
    const engine = createEngine();
    const code = `
import Image from 'next/legacy/image';
import { cookies } from 'next/headers';
export default async function Dashboard() {
  const store = cookies();
  const width = window.innerWidth;
  return <Image src="/x.png" alt="x" width={100} height={100} />;
}`;
    const mig = await engine.migrateContent('app/dash/page.tsx', code, {
      framework: 'nextjs',
      fromVersion: '14',
      toVersion: '16',
    });
    assert.ok(mig);
    assert.ok(mig.updatedContent.startsWith("'use client';"));
    assert.ok(mig.updatedContent.includes("from 'next/image'"));
    assert.ok(mig.updatedContent.includes('await cookies()'));
  });
});

describe('ReactNativeAdapter', () => {
  it('flags raw TouchableOpacity, missing accessibilityLabel, and deprecated AsyncStorage', async () => {
    const engine = createEngine();
    const code = `
import React from 'react';
import { TouchableOpacity, Image, AsyncStorage, StyleSheet } from 'react-native';

export function Profile() {
  return (
    <TouchableOpacity style={styles.btn}>
      <Image source={{ uri: 'https://example.com/a.png' }} />
    </TouchableOpacity>
  );
}
const styles = StyleSheet.create({ btn: { backgroundColor: '#3b82f6' } });
`;
    const mig = await engine.migrateContent('Profile.native.tsx', code, {
      framework: 'react-native',
      fromVersion: '0.74',
      toVersion: '0.84',
    });
    assert.ok(mig);
    const ids = mig.diagnostics.map((d) => d.ruleId);
    assert.ok(ids.includes('ds/no-raw-element'));
    assert.ok(ids.includes('a11y/native-accessibility-label'));
    assert.ok(ids.includes('token/no-hardcoded-color'));
    assert.ok(ids.includes('rn/deprecated-async-storage'));
  });
});
