import type {
  CheckContext,
  FrameworkAdapter,
  MigrateContext,
} from '@madhavsharmaofficial/design-guard-core';
import { analyzeJsxFamily, migrateJsxFamily } from './jsx-analyzer.js';

const REACT_EXTENSIONS = ['.tsx', '.jsx', '.ts', '.js'] as const;

function hasImport(content: string | undefined, pkg: string): boolean {
  if (!content) return false;
  return new RegExp(`from\\s+['"]${pkg}(?:/|['"])`).test(content);
}

/**
 * React (v16-v19+) AST adapter.
 */
export const ReactAdapter: FrameworkAdapter = {
  id: 'react',
  displayName: 'React',
  extensions: REACT_EXTENSIONS,
  supports(filePath, content) {
    if (!REACT_EXTENSIONS.some((ext) => filePath.endsWith(ext))) return false;
    if (hasImport(content, 'react-native') || hasImport(content, 'next')) return false;
    return filePath.endsWith('.tsx') || filePath.endsWith('.jsx') || hasImport(content, 'react');
  },
  async check(ctx: CheckContext) {
    return analyzeJsxFamily('react', ctx.filePath, ctx.content, ctx.config);
  },
  async migrate(ctx: MigrateContext) {
    return migrateJsxFamily('react', ctx.filePath, ctx.content, ctx.config, ctx.target, ctx.llm);
  },
};

/**
 * Next.js (v13-v16+ App/Pages Router, SSR/RSC) AST adapter.
 */
export const NextjsAdapter: FrameworkAdapter = {
  id: 'nextjs',
  displayName: 'Next.js',
  extensions: REACT_EXTENSIONS,
  supports(filePath, content) {
    if (!REACT_EXTENSIONS.some((ext) => filePath.endsWith(ext))) return false;
    return (
      hasImport(content, 'next') ||
      filePath.includes('/app/') ||
      filePath.includes('/pages/')
    );
  },
  async check(ctx: CheckContext) {
    return analyzeJsxFamily('nextjs', ctx.filePath, ctx.content, ctx.config);
  },
  async migrate(ctx: MigrateContext) {
    return migrateJsxFamily('nextjs', ctx.filePath, ctx.content, ctx.config, ctx.target, ctx.llm);
  },
};

/**
 * React Native (v0.70-v0.84+) AST adapter.
 */
export const ReactNativeAdapter: FrameworkAdapter = {
  id: 'react-native',
  displayName: 'React Native',
  extensions: REACT_EXTENSIONS,
  supports(filePath, content) {
    if (!REACT_EXTENSIONS.some((ext) => filePath.endsWith(ext))) return false;
    return hasImport(content, 'react-native') || filePath.endsWith('.native.tsx') || filePath.endsWith('.native.jsx');
  },
  async check(ctx: CheckContext) {
    return analyzeJsxFamily('react-native', ctx.filePath, ctx.content, ctx.config);
  },
  async migrate(ctx: MigrateContext) {
    return migrateJsxFamily('react-native', ctx.filePath, ctx.content, ctx.config, ctx.target, ctx.llm);
  },
};

export * from './jsx-analyzer.js';
