import { parse } from '@vue/compiler-sfc';
import {
  matchColorToken,
  offsetToSpan,
  type CheckContext,
  type CodePatch,
  type Diagnostic,
  type FrameworkAdapter,
  type MigrateContext,
} from '@madhavsharmaofficial/design-guard-core';

interface VueTemplateNode {
  type: number;
  tag?: string;
  props?: Array<{
    type: number;
    name: string;
    modifiers?: Array<string | { content: string }>;
    arg?: { content?: string; loc?: { start: { offset: number }; end: { offset: number } } };
    loc: { start: { offset: number }; end: { offset: number } };
  }>;
  children?: VueTemplateNode[];
  loc: { start: { offset: number }; end: { offset: number } };
}

function walkVueTemplate(node: VueTemplateNode | undefined, visit: (n: VueTemplateNode) => void): void {
  if (!node) return;
  visit(node);
  for (const child of node.children ?? []) {
    walkVueTemplate(child, visit);
  }
}

function analyzeVue(ctx: CheckContext): Diagnostic[] {
  const { filePath, content, config } = ctx;
  const diagnostics: Diagnostic[] = [];
  let descriptor: ReturnType<typeof parse>['descriptor'];
  try {
    const parsed = parse(content, { filename: filePath });
    if (parsed.errors.length > 0) {
      diagnostics.push({
        ruleId: 'vue/parse-error',
        category: 'migration',
        severity: 'error',
        framework: 'vue',
        filePath,
        message: `Vue SFC parse error: ${parsed.errors[0].message}`,
        span: { start: 0, end: 0, line: 1, column: 1 },
      });
      return diagnostics;
    }
    descriptor = parsed.descriptor;
  } catch (err) {
    diagnostics.push({
      ruleId: 'vue/parse-error',
      category: 'migration',
      severity: 'error',
      framework: 'vue',
      filePath,
      message: `Vue SFC parse error: ${err instanceof Error ? err.message : String(err)}`,
      span: { start: 0, end: 0, line: 1, column: 1 },
    });
    return diagnostics;
  }

  // 1. Walk <template> AST
  if (descriptor.template?.ast) {
    walkVueTemplate(descriptor.template.ast as unknown as VueTemplateNode, (node) => {
      if (node.type !== 1 || !node.tag) return; // type 1 = Element
      const start = node.loc.start.offset;
      const end = Math.min(node.loc.end.offset, start + node.tag.length + 2);

      if (node.tag === 'button' || node.tag === 'input') {
        const dsName = node.tag === 'button' ? 'Button' : 'Input';
        diagnostics.push({
          ruleId: 'ds/no-raw-element',
          category: 'component-governance',
          severity: 'warning',
          framework: 'vue',
          filePath,
          message: `Raw <${node.tag}> bypasses Design System <${dsName}> component.`,
          suggestion: `Import <${dsName}> from @ds/vue.`,
          span: offsetToSpan(content, start, end),
        });
      }

      if (node.tag === 'img') {
        const hasAlt = (node.props ?? []).some(
          (p) => p.name === 'alt' || (p.name === 'bind' && p.arg?.content === 'alt')
        );
        if (!hasAlt) {
          diagnostics.push({
            ruleId: 'a11y/img-alt',
            category: 'accessibility',
            severity: 'error',
            framework: 'vue',
            filePath,
            message: '<img> element must have an "alt" attribute.',
            span: offsetToSpan(content, start, end),
          });
        }
      }

      // v-for requires :key
      const hasVFor = (node.props ?? []).some((p) => p.name === 'for');
      if (hasVFor) {
        const hasKey = (node.props ?? []).some(
          (p) => p.name === 'bind' && p.arg?.content === 'key'
        );
        if (!hasKey) {
          diagnostics.push({
            ruleId: 'vue/require-v-for-key',
            category: 'component-governance',
            severity: 'error',
            framework: 'vue',
            filePath,
            message: 'Elements with "v-for" must declare a bound ":key" attribute.',
            span: offsetToSpan(content, start, end),
          });
        }
      }

      // Vue 2 .sync modifier -> Vue 3 v-model:prop
      for (const prop of node.props ?? []) {
        const hasSync = prop.modifiers?.some((m) =>
          typeof m === 'string' ? m === 'sync' : m.content === 'sync'
        );
        if (prop.name === 'bind' && hasSync && prop.arg?.content) {
          const propName = prop.arg.content;
          const propText = content.slice(prop.loc.start.offset, prop.loc.end.offset);
          const rhsMatch = propText.match(/=\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s"'=<>`]+)/);
          const rawRhs = rhsMatch?.[1];
          const rhs = rawRhs
            ? rawRhs.startsWith('"') || rawRhs.startsWith("'")
              ? rawRhs
              : `"${rawRhs}"`
            : '""';
          diagnostics.push({
            ruleId: 'vue/no-deprecated-sync-modifier',
            category: 'migration',
            severity: 'warning',
            framework: 'vue',
            filePath,
            message: `Vue 2 ".sync" modifier on "${propName}" is deprecated; migrate to "v-model:${propName}".`,
            span: offsetToSpan(content, prop.loc.start.offset, prop.loc.end.offset),
            fix: {
              start: prop.loc.start.offset,
              end: prop.loc.end.offset,
              replacement: `v-model:${propName}=${rhs}`,
              description: `Migrate :${propName}.sync -> v-model:${propName}`,
            },
          });
        }
      }
    });
  }

  // 2. Check <style> blocks for hardcoded hex colors
  for (const styleBlock of descriptor.styles) {
    const styleStart = styleBlock.loc.start.offset;
    const styleText = styleBlock.content;
    const hexRegex = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
    let match: RegExpExecArray | null;
    while ((match = hexRegex.exec(styleText)) !== null) {
      const absStart = styleStart + match.index;
      const absEnd = absStart + match[0].length;
      const token = matchColorToken(match[0], config.tokens);
      diagnostics.push({
        ruleId: 'token/no-hardcoded-color',
        category: 'design-token',
        severity: 'warning',
        framework: 'vue',
        filePath,
        message: `Hardcoded color "${match[0]}" in <style>.${token ? ` Matches token "${token}".` : ''}`,
        span: offsetToSpan(content, absStart, absEnd),
        fix: token
          ? {
              start: absStart,
              end: absEnd,
              replacement: `var(--dg-color-${token})`,
              description: `Replace ${match[0]} with var(--dg-color-${token})`,
            }
          : undefined,
      });
    }
  }

  return diagnostics;
}

/**
 * Vue (v2 -> v3 SFC) AST adapter powered by `@vue/compiler-sfc`.
 */
export const VueAdapter: FrameworkAdapter = {
  id: 'vue',
  displayName: 'Vue',
  extensions: ['.vue'],
  supports(filePath) {
    return filePath.endsWith('.vue');
  },
  async check(ctx: CheckContext) {
    return analyzeVue(ctx);
  },
  async migrate(ctx: MigrateContext) {
    const diagnostics = analyzeVue(ctx);
    const patches: CodePatch[] = [];
    for (const d of diagnostics) {
      if (d.fix) patches.push(d.fix);
    }
    return {
      patches,
      diagnostics,
      usedLlmFallback: false,
    };
  },
};
