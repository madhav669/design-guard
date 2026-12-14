import { createRequire } from 'node:module';
import Parser from 'web-tree-sitter';
import {
  matchColorToken,
  matchSpacingToken,
  offsetToSpan,
  type CheckContext,
  type CodePatch,
  type Diagnostic,
  type FrameworkAdapter,
  type MigrateContext,
} from '@madhavsharmaofficial/design-guard-core';

const require = createRequire(import.meta.url);

type TSNode = Parser.SyntaxNode;

let initPromise: Promise<void> | null = null;
const parserCache = new Map<'swift' | 'kotlin', Parser>();

async function getParser(lang: 'swift' | 'kotlin'): Promise<Parser> {
  const cached = parserCache.get(lang);
  if (cached) return cached;

  if (!initPromise) {
    initPromise = Parser.init();
  }
  await initPromise;

  const wasmPath = require.resolve(`tree-sitter-wasms/out/tree-sitter-${lang}.wasm`);
  const language = await Parser.Language.load(wasmPath);
  const parser = new Parser();
  parser.setLanguage(language);
  parserCache.set(lang, parser);
  return parser;
}

function walkTree(node: TSNode, visit: (n: TSNode) => void): void {
  visit(node);
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    if (child) walkTree(child, visit);
  }
}

async function analyzeSwift(ctx: CheckContext): Promise<Diagnostic[]> {
  const { filePath, content, config } = ctx;
  const parser = await getParser('swift');
  const tree = parser.parse(content);
  const diagnostics: Diagnostic[] = [];

  walkTree(tree.rootNode, (node) => {
    if (node.type !== 'call_expression') return;
    const text = node.text;
    const callee = node.child(0)?.text ?? '';

    // 1. Raw SwiftUI primitives bypassing DS
    if (callee === 'Button' || callee === 'TextField') {
      const dsName = callee === 'Button' ? 'DSButton' : 'DSTextField';
      diagnostics.push({
        ruleId: 'ds/no-raw-element',
        category: 'component-governance',
        severity: 'warning',
        framework: 'swift',
        filePath,
        message: `Raw SwiftUI ${callee}(...) bypasses Design System ${dsName}.`,
        suggestion: `Use ${dsName} from DesignSystem module.`,
        span: offsetToSpan(content, node.startIndex, node.startIndex + callee.length),
      });
    }

    // 2. Hardcoded Color(...) or hex string
    if (callee === 'Color' && (text.includes('red:') || text.includes('#') || text.includes('0x'))) {
      const hexMatch = text.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/);
      const matched = hexMatch ? matchColorToken(hexMatch[0], config.tokens) : null;
      diagnostics.push({
        ruleId: 'token/no-hardcoded-color',
        category: 'design-token',
        severity: 'warning',
        framework: 'swift',
        filePath,
        message: `Hardcoded SwiftUI Color literal.${matched ? ` Matches token "${matched}".` : ' Use DSTokens.Color.'}`,
        span: offsetToSpan(content, node.startIndex, node.endIndex),
      });
    }

    // 3. SwiftUI Image missing .accessibilityLabel
    if (callee === 'Image') {
      const parentText = node.parent?.parent?.text ?? text;
      if (!parentText.includes('accessibilityLabel') && !parentText.includes('accessibilityHidden')) {
        diagnostics.push({
          ruleId: 'a11y/swiftui-image-label',
          category: 'accessibility',
          severity: 'warning',
          framework: 'swift',
          filePath,
          message: 'SwiftUI Image should declare .accessibilityLabel(...) or .accessibilityHidden(true).',
          span: offsetToSpan(content, node.startIndex, node.startIndex + 5),
        });
      }
    }

    // 4. Deprecated .foregroundColor(...) -> .foregroundStyle(...)
    if (callee.endsWith('.foregroundColor')) {
      const dotOffset = node.startIndex + callee.lastIndexOf('.foregroundColor');
      const endOffset = dotOffset + '.foregroundColor'.length;
      diagnostics.push({
        ruleId: 'swiftui/no-deprecated-foreground-color',
        category: 'migration',
        severity: 'info',
        framework: 'swift',
        filePath,
        message: '".foregroundColor(...)" is deprecated in modern SwiftUI; migrate to ".foregroundStyle(...)".',
        span: offsetToSpan(content, dotOffset, endOffset),
        fix: {
          start: dotOffset,
          end: endOffset,
          replacement: '.foregroundStyle',
          description: 'Migrate .foregroundColor -> .foregroundStyle',
        },
      });
    }
  });

  return diagnostics;
}

async function analyzeKotlin(ctx: CheckContext): Promise<Diagnostic[]> {
  const { filePath, content, config } = ctx;
  const parser = await getParser('kotlin');
  const tree = parser.parse(content);
  const diagnostics: Diagnostic[] = [];

  walkTree(tree.rootNode, (node) => {
    // 1. Material 2 -> Material 3 import migration
    if (node.type === 'import_header') {
      const text = node.text;
      const m2Prefix = 'androidx.compose.material.';
      const idx = text.indexOf(m2Prefix);
      if (idx !== -1 && !text.includes('androidx.compose.material.icons')) {
        const absStart = node.startIndex + idx;
        const absEnd = absStart + m2Prefix.length;
        diagnostics.push({
          ruleId: 'compose/material2-to-material3',
          category: 'migration',
          severity: 'warning',
          framework: 'kotlin',
          filePath,
          message: 'Jetpack Compose Material 2 import detected; migrate to Material 3.',
          span: offsetToSpan(content, absStart, absEnd),
          fix: {
            start: absStart,
            end: absEnd,
            replacement: 'androidx.compose.material3.',
            description: 'Migrate androidx.compose.material -> material3',
          },
        });
      }
    }

    // 2. Call expressions (Button, TextField, Color, Image)
    if (node.type === 'call_expression') {
      const callee = node.child(0)?.text ?? '';
      const text = node.text;

      if (callee === 'Button' || callee === 'TextField' || callee === 'OutlinedTextField') {
        const dsName = callee === 'Button' ? 'DSButton' : 'DSTextField';
        diagnostics.push({
          ruleId: 'ds/no-raw-element',
          category: 'component-governance',
          severity: 'warning',
          framework: 'kotlin',
          filePath,
          message: `Raw Compose ${callee}(...) bypasses Design System ${dsName}.`,
          suggestion: `Use ${dsName} from com.ds.compose.`,
          span: offsetToSpan(content, node.startIndex, node.startIndex + callee.length),
        });
      }

      if (callee === 'Color') {
        const argbMatch = text.match(/0x(?:[0-9a-fA-F]{2})?([0-9a-fA-F]{6})/);
        const hex = argbMatch ? `#${argbMatch[1]}` : null;
        const matched = hex ? matchColorToken(hex, config.tokens) : null;
        diagnostics.push({
          ruleId: 'token/no-hardcoded-color',
          category: 'design-token',
          severity: 'warning',
          framework: 'kotlin',
          filePath,
          message: `Hardcoded Compose Color literal.${matched ? ` Matches token "${matched}".` : ' Use DSTheme.colors.'}`,
          span: offsetToSpan(content, node.startIndex, node.endIndex),
        });
      }

      if (callee === 'Image') {
        if (!text.includes('contentDescription') || /contentDescription\s*=\s*null/.test(text)) {
          diagnostics.push({
            ruleId: 'a11y/compose-content-description',
            category: 'accessibility',
            severity: 'warning',
            framework: 'kotlin',
            filePath,
            message: 'Compose Image should provide a non-null "contentDescription" for TalkBack accessibility.',
            span: offsetToSpan(content, node.startIndex, node.startIndex + 5),
          });
        }
      }
    }

    // 3. Hardcoded .dp spacing literals
    if (node.type === 'navigation_expression' && node.text.endsWith('.dp')) {
      const dpVal = node.text;
      const token = matchSpacingToken(dpVal, config.tokens);
      if (token) {
        diagnostics.push({
          ruleId: 'token/no-hardcoded-spacing',
          category: 'design-token',
          severity: 'info',
          framework: 'kotlin',
          filePath,
          message: `Hardcoded spacing "${dpVal}" matches Design System token "spacing.${token}".`,
          span: offsetToSpan(content, node.startIndex, node.endIndex),
        });
      }
    }
  });

  return diagnostics;
}

/**
 * Swift (SwiftUI) AST adapter powered by `web-tree-sitter`.
 */
export const SwiftAdapter: FrameworkAdapter = {
  id: 'swift',
  displayName: 'Swift (SwiftUI)',
  extensions: ['.swift'],
  supports(filePath) {
    return filePath.endsWith('.swift');
  },
  async check(ctx: CheckContext) {
    return analyzeSwift(ctx);
  },
  async migrate(ctx: MigrateContext) {
    const diagnostics = await analyzeSwift(ctx);
    const patches: CodePatch[] = diagnostics.flatMap((d) => (d.fix ? [d.fix] : []));
    return { patches, diagnostics, usedLlmFallback: false };
  },
};

/**
 * Kotlin (Jetpack Compose) AST adapter powered by `web-tree-sitter`.
 */
export const KotlinAdapter: FrameworkAdapter = {
  id: 'kotlin',
  displayName: 'Kotlin (Jetpack Compose)',
  extensions: ['.kt', '.kts'],
  supports(filePath) {
    return filePath.endsWith('.kt') || filePath.endsWith('.kts');
  },
  async check(ctx: CheckContext) {
    return analyzeKotlin(ctx);
  },
  async migrate(ctx: MigrateContext) {
    const diagnostics = await analyzeKotlin(ctx);
    const patches: CodePatch[] = diagnostics.flatMap((d) => (d.fix ? [d.fix] : []));
    return { patches, diagnostics, usedLlmFallback: false };
  },
};
