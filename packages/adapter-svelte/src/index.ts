import { parse } from 'svelte/compiler';
import {
  matchColorToken,
  offsetToSpan,
  type CheckContext,
  type CodePatch,
  type Diagnostic,
  type FrameworkAdapter,
  type MigrateContext,
} from '@madhavsharmaofficial/design-guard-core';

interface AstNodeLike {
  type?: string;
  name?: string;
  start?: number;
  end?: number;
  attributes?: Array<{
    type?: string;
    name?: string;
    start?: number;
    end?: number;
    value?: Array<{ type?: string; data?: string; raw?: string; start?: number; end?: number }> | boolean;
  }>;
  fragment?: { nodes?: AstNodeLike[] };
  nodes?: AstNodeLike[];
  consequent?: { nodes?: AstNodeLike[] };
  alternate?: { nodes?: AstNodeLike[] };
  body?: AstNodeLike[];
}

function walkSvelteNodes(node: AstNodeLike | undefined, visit: (n: AstNodeLike) => void): void {
  if (!node) return;
  visit(node);
  const children = [
    ...(node.nodes ?? []),
    ...(node.fragment?.nodes ?? []),
    ...(node.consequent?.nodes ?? []),
    ...(node.alternate?.nodes ?? []),
    ...(node.body ?? []),
  ];
  for (const child of children) {
    walkSvelteNodes(child, visit);
  }
}

function analyzeSvelte(ctx: CheckContext): Diagnostic[] {
  const { filePath, content, config } = ctx;
  const diagnostics: Diagnostic[] = [];

  let ast: {
    fragment?: AstNodeLike;
    instance?: { start: number; end: number; content?: { start: number; end: number; body?: unknown[] } };
    css?: { start: number; end: number; content?: { start: number; end: number } };
  };
  try {
    ast = parse(content, { modern: true }) as unknown as typeof ast;
  } catch (err) {
    diagnostics.push({
      ruleId: 'svelte/parse-error',
      category: 'migration',
      severity: 'error',
      framework: 'svelte',
      filePath,
      message: `Svelte parse error: ${err instanceof Error ? err.message : String(err)}`,
      span: { start: 0, end: 0, line: 1, column: 1 },
    });
    return diagnostics;
  }

  // 1. Walk template AST
  walkSvelteNodes(ast.fragment, (node) => {
    if (node.type !== 'RegularElement' || !node.name) return;
    const start = node.start ?? 0;
    const end = node.end ?? start + node.name.length;

    if (node.name === 'button' || node.name === 'input') {
      const dsName = node.name === 'button' ? 'Button' : 'Input';
      diagnostics.push({
        ruleId: 'ds/no-raw-element',
        category: 'component-governance',
        severity: 'warning',
        framework: 'svelte',
        filePath,
        message: `Raw <${node.name}> bypasses Design System <${dsName}> component.`,
        suggestion: `Import <${dsName}> from @ds/svelte.`,
        span: offsetToSpan(content, start, Math.min(end, start + node.name.length + 2)),
      });
    }

    if (node.name === 'img') {
      const hasAlt = (node.attributes ?? []).some((a) => a.name === 'alt');
      if (!hasAlt) {
        diagnostics.push({
          ruleId: 'a11y/img-alt',
          category: 'accessibility',
          severity: 'error',
          framework: 'svelte',
          filePath,
          message: '<img> element must have an "alt" attribute.',
          span: offsetToSpan(content, start, Math.min(end, start + 5)),
        });
      }
    }

    // Inline style hex check
    for (const attr of node.attributes ?? []) {
      if (attr.name === 'style' && Array.isArray(attr.value)) {
        for (const chunk of attr.value) {
          const text = chunk.raw ?? chunk.data ?? '';
          const hex = text.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/);
          if (hex && chunk.start !== undefined && chunk.end !== undefined) {
            const token = matchColorToken(hex[0], config.tokens);
            diagnostics.push({
              ruleId: 'token/no-hardcoded-color',
              category: 'design-token',
              severity: 'warning',
              framework: 'svelte',
              filePath,
              message: `Hardcoded color "${hex[0]}" in inline style.${token ? ` Use var(--dg-color-${token}).` : ''}`,
              span: offsetToSpan(content, chunk.start, chunk.end),
            });
          }
        }
      }
    }
  });

  // 2. Check <style> block for hardcoded hex colors
  if (ast.css?.content) {
    const cssStart = ast.css.content.start;
    const cssText = content.slice(cssStart, ast.css.content.end);
    const hexRegex = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
    let match: RegExpExecArray | null;
    while ((match = hexRegex.exec(cssText)) !== null) {
      const absStart = cssStart + match.index;
      const absEnd = absStart + match[0].length;
      const token = matchColorToken(match[0], config.tokens);
      diagnostics.push({
        ruleId: 'token/no-hardcoded-color',
        category: 'design-token',
        severity: 'warning',
        framework: 'svelte',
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

  // 3. Check <script> for Svelte 3/4 legacy patterns (export let, $:)
  if (ast.instance?.content) {
    const scriptStart = ast.instance.content.start;
    const scriptText = content.slice(scriptStart, ast.instance.content.end);

    const exportLetRe =
      /\bexport\s+let\s+([A-Za-z_$][\w$]*)(?:\s*:\s*([^=;\n]+))?(?:\s*=\s*([^;\n]+))?\s*;?/g;
    let expMatch: RegExpExecArray | null;
    while ((expMatch = exportLetRe.exec(scriptText)) !== null) {
      const absStart = scriptStart + expMatch.index;
      const absEnd = absStart + expMatch[0].length;
      const propName = expMatch[1];
      const tsType = expMatch[2]?.trim();
      const defaultVal = expMatch[3]?.trim();
      const binding = defaultVal ? `${propName} = ${defaultVal}` : propName;
      const replacement = tsType
        ? `let { ${binding} }: { ${propName}${defaultVal ? '?' : ''}: ${tsType} } = $props();`
        : `let { ${binding} } = $props();`;
      diagnostics.push({
        ruleId: 'svelte/no-legacy-export-let',
        category: 'migration',
        severity: 'info',
        framework: 'svelte',
        filePath,
        message: `Legacy Svelte 3/4 "export let ${propName}" can be migrated to Svelte 5 "$props()" rune.`,
        span: offsetToSpan(content, absStart, absEnd),
        fix: {
          start: absStart,
          end: absEnd,
          replacement,
          description: `Migrate export let ${propName} -> $props() rune`,
        },
      });
    }

    const reactiveRe = /^\s*\$:\s*([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+);?/gm;
    let rxMatch: RegExpExecArray | null;
    while ((rxMatch = reactiveRe.exec(scriptText)) !== null) {
      const leadingWs = rxMatch[0].match(/^\s*/)?.[0] ?? '';
      const absStart = scriptStart + rxMatch.index + leadingWs.length;
      const absEnd = scriptStart + rxMatch.index + rxMatch[0].length;
      const varName = rxMatch[1];
      const expr = rxMatch[2].trim();
      diagnostics.push({
        ruleId: 'svelte/no-legacy-reactive-label',
        category: 'migration',
        severity: 'info',
        framework: 'svelte',
        filePath,
        message: `Legacy Svelte 3/4 "$: ${varName} = ..." can be migrated to Svelte 5 "$derived(...)".`,
        span: offsetToSpan(content, absStart, absEnd),
        fix: {
          start: absStart,
          end: absEnd,
          replacement: `const ${varName} = $derived(${expr});`,
          description: `Migrate $: ${varName} -> $derived()`,
        },
      });
    }
  }

  return diagnostics;
}

/**
 * Svelte (v3/v4 -> v5 Runes) AST adapter powered by `svelte/compiler`.
 */
export const SvelteAdapter: FrameworkAdapter = {
  id: 'svelte',
  displayName: 'Svelte',
  extensions: ['.svelte'],
  supports(filePath) {
    return filePath.endsWith('.svelte');
  },
  async check(ctx: CheckContext) {
    return analyzeSvelte(ctx);
  },
  async migrate(ctx: MigrateContext) {
    const diagnostics = analyzeSvelte(ctx);
    const toMajor = Number.parseInt(ctx.target.toVersion.replace(/[^0-9]/g, ''), 10);
    const shouldMigrateRunes = Number.isNaN(toMajor) || toMajor >= 5 || ctx.target.toVersion === 'latest';

    const patches: CodePatch[] = [];
    for (const d of diagnostics) {
      if (!d.fix) continue;
      if (d.category === 'migration' && !shouldMigrateRunes) continue;
      patches.push(d.fix);
    }

    return {
      patches,
      diagnostics,
      usedLlmFallback: false,
    };
  },
};
