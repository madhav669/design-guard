import { createRequire } from 'node:module';
import { Language, Parser, type Node as TSNode } from 'web-tree-sitter';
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

let initPromise: Promise<void> | null = null;
const parserPromises = new Map<'swift' | 'kotlin' | 'dart', Promise<Parser>>();

async function getParser(lang: 'swift' | 'kotlin' | 'dart'): Promise<Parser> {
  const existing = parserPromises.get(lang);
  if (existing) return existing;

  const promise = (async () => {
    if (!initPromise) {
      initPromise = Parser.init();
    }
    await initPromise;

    const wasmPath = require.resolve(`tree-sitter-wasms/out/tree-sitter-${lang}.wasm`);
    const language = await Language.load(wasmPath);
    const parser = new Parser();
    parser.setLanguage(language);
    return parser;
  })();

  parserPromises.set(lang, promise);
  return promise;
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
  if (!tree) return diagnostics;

  try {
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
  } finally {
    tree.delete();
  }

  return diagnostics;
}

async function analyzeKotlin(ctx: CheckContext): Promise<Diagnostic[]> {
  const { filePath, content, config } = ctx;
  const parser = await getParser('kotlin');
  const tree = parser.parse(content);
  const diagnostics: Diagnostic[] = [];
  if (!tree) return diagnostics;

  try {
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
  } finally {
    tree.delete();
  }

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

const FLUTTER_DEPRECATED_BUTTONS: Record<string, { replacement: string; ruleId: string }> = {
  RaisedButton: { replacement: 'ElevatedButton', ruleId: 'flutter/no-deprecated-raised-button' },
  FlatButton: { replacement: 'TextButton', ruleId: 'flutter/no-deprecated-flat-button' },
  OutlineButton: { replacement: 'OutlinedButton', ruleId: 'flutter/no-deprecated-outline-button' },
};

const FLUTTER_RAW_ELEMENTS = new Set([
  'ElevatedButton',
  'TextButton',
  'OutlinedButton',
  'CupertinoButton',
  'TextField',
  'TextFormField',
]);

interface DartCallInfo {
  rootTypeName: string;
  memberName?: string;
  patchNode: TSNode;
  argsNode: TSNode;
}

function extractDartCallArgs(selectorNode: TSNode | null | undefined): TSNode | null {
  if (!selectorNode || selectorNode.type !== 'selector') return null;
  const part = selectorNode.namedChild(0);
  if (part?.type === 'argument_part') {
    for (let i = 0; i < part.namedChildCount; i++) {
      const child = part.namedChild(i);
      if (child?.type === 'arguments') return child;
    }
  }
  return null;
}

function unwrapDartSelectorIdent(selectorNode: TSNode | null | undefined): TSNode | null {
  if (!selectorNode || selectorNode.type !== 'selector') return null;
  const inner = selectorNode.namedChild(0);
  if (inner?.type === 'unconditional_assignable_selector' || inner?.type === 'conditional_assignable_selector') {
    return inner.namedChild(0) ?? null;
  }
  return inner ?? null;
}

function getDartCallInfo(node: TSNode, flutterPrefixes: Set<string>): DartCallInfo | null {
  // Handle `tree-sitter-dart` generic call quirk inside named_argument: `RaisedButton<T>(...)`
  // parses as `relational_expression(relational_expression(ident, '<', ...), '>', record_literal|parenthesized_expression)`.
  if (node.type === 'relational_expression' && node.namedChildCount >= 3) {
    const left = node.namedChild(0);
    const op = node.namedChild(1);
    const right = node.namedChild(2);
    if (
      op?.type === 'relational_operator' &&
      op.text === '>' &&
      left?.type === 'relational_expression' &&
      left.namedChild(1)?.text === '<' &&
      (right?.type === 'record_literal' || right?.type === 'parenthesized_expression')
    ) {
      const ident = left.namedChild(0);
      if (ident?.type === 'identifier') {
        return { rootTypeName: ident.text, patchNode: ident, argsNode: right };
      }
    }
  }

  // Handle `const Foo(...)`, `const mat.Color(...)`, `const mat.EdgeInsets.all(16)`, `new Foo<T>(...)`
  if (node.type === 'const_object_expression' || node.type === 'new_expression') {
    const typeIdents: TSNode[] = [];
    let memberNode: TSNode | null = null;
    let argsNode: TSNode | null = null;
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i);
      if (!child) continue;
      if (child.type === 'type_identifier') {
        typeIdents.push(child);
      } else if (child.type === 'identifier') {
        memberNode = child;
      } else if (child.type === 'arguments') {
        argsNode = child;
      }
    }
    if (typeIdents.length === 0 || !argsNode) return null;

    if (flutterPrefixes.has(typeIdents[0]!.text)) {
      if (typeIdents.length >= 2) {
        // `const mat.EdgeInsets.all(16)` -> typeIdents=[mat, EdgeInsets], memberNode=all
        return {
          rootTypeName: typeIdents[1]!.text,
          memberName: memberNode?.text,
          patchNode: typeIdents[1]!,
          argsNode,
        };
      }
      if (memberNode) {
        // `const mat.Color(0xFF...)` -> typeIdents=[mat], memberNode=Color
        return {
          rootTypeName: memberNode.text,
          patchNode: memberNode,
          argsNode,
        };
      }
    }

    const firstType = typeIdents[0]!;
    const parts = firstType.text.split('.');
    const rootTypeName =
      parts.length === 2 && flutterPrefixes.has(parts[0]!) ? parts[1]! : firstType.text;
    return { rootTypeName, memberName: memberNode?.text, patchNode: firstType, argsNode };
  }

  // Regular call: `identifier (<T>)?(args)` or `identifier.member (<T>)?(args)` or `prefix.Type(.member)? (<T>)?(args)`
  if (node.type !== 'identifier') return null;
  const parentType = node.parent?.type;
  if (
    parentType === 'class_definition' ||
    parentType === 'function_signature' ||
    parentType === 'unconditional_assignable_selector' ||
    parentType === 'conditional_assignable_selector' ||
    parentType === 'cascade_selector' ||
    parentType === 'label' ||
    parentType === 'const_object_expression' ||
    parentType === 'new_expression'
  ) {
    return null;
  }

  const firstSel = node.nextNamedSibling;
  if (firstSel?.type !== 'selector') return null;

  // Direct call (including generic calls like `RaisedButton<int>(...)`)
  const directArgs = extractDartCallArgs(firstSel);
  if (directArgs) {
    return { rootTypeName: node.text, patchNode: node, argsNode: directArgs };
  }

  // Member or prefixed import call
  if (firstSel.text.startsWith('.')) {
    const firstMember = unwrapDartSelectorIdent(firstSel);
    const secondSel = firstSel.nextNamedSibling;

    // Prefixed Flutter import: `mat.ElevatedButton(...)` or `mat.EdgeInsets.all(16)`
    if (firstMember && flutterPrefixes.has(node.text)) {
      const prefixedArgs = extractDartCallArgs(secondSel);
      if (prefixedArgs) {
        return { rootTypeName: firstMember.text, patchNode: firstMember, argsNode: prefixedArgs };
      }
      if (secondSel?.type === 'selector' && secondSel.text.startsWith('.')) {
        const secondMember = unwrapDartSelectorIdent(secondSel);
        const thirdArgs = extractDartCallArgs(secondSel.nextNamedSibling);
        if (secondMember && thirdArgs) {
          return {
            rootTypeName: firstMember.text,
            memberName: secondMember.text,
            patchNode: firstMember,
            argsNode: thirdArgs,
          };
        }
      }
    }

    const memberArgs = extractDartCallArgs(secondSel);
    if (firstMember && memberArgs) {
      return {
        rootTypeName: node.text,
        memberName: firstMember.text,
        patchNode: node,
        argsNode: memberArgs,
      };
    }
  }

  return null;
}

function hasDartAncestorMatching(node: TSNode, predicate: (ancestor: TSNode) => boolean): boolean {
  let curr: TSNode | null = node.parent;
  while (curr) {
    if (predicate(curr)) return true;
    curr = curr.parent;
  }
  return false;
}

function isNodeInside(node: TSNode, container: TSNode | null | undefined): boolean {
  return Boolean(container && node.startIndex >= container.startIndex && node.endIndex <= container.endIndex);
}

function isPositiveKIsWebExpr(condText: string): boolean {
  const cleaned = condText.replace(/^\(([\s\S]*)\)$/, '$1').trim();
  return /^kIsWeb$/.test(cleaned) || /^kIsWeb\s*&&/.test(cleaned) || /&&\s*kIsWeb$/.test(cleaned);
}

function isNegatedKIsWebExpr(condText: string): boolean {
  const cleaned = condText.replace(/^\(([\s\S]*)\)$/, '$1').trim();
  return /^!\s*kIsWeb$/.test(cleaned) || /^kIsWeb\s*==\s*false$/.test(cleaned);
}

function statementAlwaysExits(stmt: TSNode | null | undefined): boolean {
  if (!stmt) return false;
  if (stmt.type === 'return_statement' || stmt.type === 'throw_expression') return true;
  if (stmt.type === 'expression_statement' && stmt.namedChild(0)?.type === 'throw_expression') return true;
  if (stmt.type === 'block') {
    for (let i = 0; i < stmt.namedChildCount; i++) {
      if (statementAlwaysExits(stmt.namedChild(i))) return true;
    }
  }
  return false;
}

function hasKIsWebGuard(node: TSNode): boolean {
  return hasDartAncestorMatching(node, (ancestor) => {
    if (ancestor.type === 'if_statement') {
      // In tree-sitter-dart, if_statement condition is unnamed-field namedChild(0)
      const cond = ancestor.childForFieldName('condition') ?? ancestor.namedChild(0);
      const consequence = ancestor.childForFieldName('consequence');
      const alternative = ancestor.childForFieldName('alternative');
      const condText = cond?.text ?? '';
      if (isPositiveKIsWebExpr(condText) && isNodeInside(node, consequence)) return true;
      if (isNegatedKIsWebExpr(condText) && isNodeInside(node, alternative)) return true;
      return false;
    }

    if (ancestor.type === 'conditional_expression') {
      const condNode = ancestor.namedChild(0);
      const consequences = ancestor.childrenForFieldName('consequence');
      const alternatives = ancestor.childrenForFieldName('alternative');
      const condText = condNode?.text ?? '';
      if (isPositiveKIsWebExpr(condText) && consequences.some((c) => isNodeInside(node, c))) return true;
      if (isNegatedKIsWebExpr(condText) && alternatives.some((a) => isNodeInside(node, a))) return true;
      return false;
    }

    if (ancestor.type === 'block') {
      for (let i = 0; i < ancestor.namedChildCount; i++) {
        const stmt = ancestor.namedChild(i);
        if (!stmt || stmt.startIndex >= node.startIndex) break;
        if (stmt.type === 'if_statement') {
          const cond = stmt.childForFieldName('condition') ?? stmt.namedChild(0);
          const consequence = stmt.childForFieldName('consequence');
          if (cond && isNegatedKIsWebExpr(cond.text) && statementAlwaysExits(consequence)) {
            return true;
          }
        }
      }
    }
    return false;
  });
}

function isSemanticsName(name: string): boolean {
  return name === 'Semantics' || name === 'ExcludeSemantics';
}

function isWrappedInSemanticsCall(node: TSNode, flutterPrefixes: Set<string>): boolean {
  let curr: TSNode | null = node.parent;
  while (curr) {
    if (curr.type === 'arguments') {
      const parent = curr.parent;
      if (parent?.type === 'const_object_expression' || parent?.type === 'new_expression') {
        const t0 = parent.namedChild(0);
        const t1 = parent.namedChild(1);
        if (t0 && isSemanticsName(t0.text)) return true;
        if (t0 && flutterPrefixes.has(t0.text) && t1 && isSemanticsName(t1.text)) return true;
      } else if (parent?.type === 'argument_part' && parent.parent?.type === 'selector') {
        const sel = parent.parent;
        const prev = sel.previousNamedSibling;
        if (prev?.type === 'identifier' && isSemanticsName(prev.text)) return true;
        if (prev?.type === 'selector' && prev.text.startsWith('.')) {
          const prevIdent = prev.previousNamedSibling;
          const member = unwrapDartSelectorIdent(prev);
          // Semantics.fromProperties(...) or widgets.Semantics(...)
          if (prevIdent?.type === 'identifier' && (isSemanticsName(prevIdent.text) || (flutterPrefixes.has(prevIdent.text) && member && isSemanticsName(member.text)))) {
            return true;
          }
        }
      }
    }
    curr = curr.parent;
  }
  return false;
}

function getDirectArguments(argsNode: TSNode): TSNode[] {
  const result: TSNode[] = [];
  for (let i = 0; i < argsNode.namedChildCount; i++) {
    const child = argsNode.namedChild(i);
    if (!child) continue;
    if (child.type === 'argument' || child.type === 'named_argument') {
      result.push(child);
    } else {
      for (let j = 0; j < child.namedChildCount; j++) {
        const nested = child.namedChild(j);
        if (nested && (nested.type === 'argument' || nested.type === 'named_argument')) {
          result.push(nested);
        }
      }
    }
  }
  return result;
}

function extractNumericLiteral(argNode: TSNode): string | null {
  const target = argNode.type === 'named_argument' ? argNode.namedChild(1) : argNode.namedChild(0);
  if (!target) return null;
  if (target.type === 'decimal_integer_literal' || target.type === 'decimal_floating_point_literal') {
    return target.text;
  }
  return null;
}

function extractColorArgHex(argsNode: TSNode): { isLiteral: boolean; opaqueHex: string | null } {
  const args = getDirectArguments(argsNode);
  if (args.length === 0) return { isLiteral: false, opaqueHex: null };
  const first = args[0]!;
  const valNode = first.type === 'named_argument' ? first.namedChild(1) : first.namedChild(0);
  if (valNode && (valNode.type === 'hex_integer_literal' || valNode.type === 'decimal_integer_literal')) {
    const fullArgb = valNode.text.match(/^0[xX]([0-9a-fA-F]{8})$/);
    if (fullArgb) {
      const argb = fullArgb[1]!;
      const alpha = argb.slice(0, 2).toUpperCase();
      return { isLiteral: true, opaqueHex: alpha === 'FF' ? `#${argb.slice(2)}` : null };
    }
    return { isLiteral: true, opaqueHex: null };
  }
  if (args.length >= 4 && args.every((a) => extractNumericLiteral(a) !== null)) {
    return { isLiteral: true, opaqueHex: null };
  }
  return { isLiteral: false, opaqueHex: null };
}

async function analyzeFlutter(ctx: CheckContext): Promise<Diagnostic[]> {
  const { filePath, content, config } = ctx;
  const parser = await getParser('dart');
  const tree = parser.parse(content);
  const diagnostics: Diagnostic[] = [];
  if (!tree) return diagnostics;

  try {
    let hasUnprefixedWebImport = false;
    const webPrefixes = new Set<string>();
    const flutterPrefixes = new Set<string>();

    walkTree(tree.rootNode, (node) => {
      if (node.type === 'import_or_export') {
        const t = node.text;
        const isConditional = /\bif\s*\(/.test(t);
        const asMatch = t.match(/\bas\s+([A-Za-z_][A-Za-z0-9_]*)/);
        if (!isConditional && (t.includes('dart:html') || t.includes('package:web/') || t.includes('dart:js_interop'))) {
          if (asMatch?.[1]) {
            webPrefixes.add(asMatch[1]);
          } else {
            hasUnprefixedWebImport = true;
          }
        }
        if (t.includes('package:flutter/') && asMatch?.[1]) {
          flutterPrefixes.add(asMatch[1]);
        }
      }
    });

    const hasWebImport = hasUnprefixedWebImport || webPrefixes.size > 0;
    const declaredLocals = new Set<string>();
    walkTree(tree.rootNode, (node) => {
      if (node.type === 'initialized_variable_definition' || node.type === 'formal_parameter') {
        const nameNode = node.childForFieldName('name') ?? node.namedChild(node.namedChildCount - 1);
        if (nameNode?.type === 'identifier') {
          declaredLocals.add(nameNode.text);
        }
      }
    });

    const flaggedWebOffsets = new Set<number>();

    walkTree(tree.rootNode, (node) => {
      if (hasWebImport && node.type === 'identifier') {
        const name = node.text;
        const parentType = node.parent?.type;

        // Case A: prefixed web access `html.window` / `web.document` / `html.localStorage`
        if (
          webPrefixes.has(name) &&
          parentType !== 'import_specification' &&
          node.nextNamedSibling?.type === 'selector' &&
          node.nextNamedSibling.text.startsWith('.')
        ) {
          const member = node.nextNamedSibling.namedChild(0);
          const memberName = (member?.namedChild(0)?.text ?? member?.text ?? '').replace(/^\?\./, '').replace(/^\./, '');
          if (memberName === 'window' || memberName === 'document' || memberName === 'localStorage') {
            if (!flaggedWebOffsets.has(node.startIndex) && !hasKIsWebGuard(node)) {
              flaggedWebOffsets.add(node.startIndex);
              diagnostics.push({
                ruleId: 'ssr/no-browser-globals-in-ssr',
                category: 'ssr-safety',
                severity: 'error',
                framework: 'flutter',
                filePath,
                message: `Flutter Web API "${name}.${memberName}" accessed without a kIsWeb guard; wrap with "if (kIsWeb)" for mobile/desktop compatibility.`,
                span: offsetToSpan(content, node.startIndex, node.nextNamedSibling.endIndex),
              });
            }
          }
        } else if (
          hasUnprefixedWebImport &&
          (name === 'window' || name === 'document' || name === 'localStorage') &&
          !declaredLocals.has(name) &&
          parentType !== 'unconditional_assignable_selector' &&
          parentType !== 'conditional_assignable_selector' &&
          parentType !== 'cascade_selector' &&
          parentType !== 'label' &&
          parentType !== 'initialized_variable_definition' &&
          parentType !== 'formal_parameter' &&
          !flaggedWebOffsets.has(node.startIndex) &&
          !hasKIsWebGuard(node)
        ) {
          flaggedWebOffsets.add(node.startIndex);
          diagnostics.push({
            ruleId: 'ssr/no-browser-globals-in-ssr',
            category: 'ssr-safety',
            severity: 'error',
            framework: 'flutter',
            filePath,
            message: `Flutter Web API "${name}" accessed without a kIsWeb guard; wrap with "if (kIsWeb)" for mobile/desktop compatibility.`,
            span: offsetToSpan(content, node.startIndex, node.endIndex),
          });
        }
      }

      const call = getDartCallInfo(node, flutterPrefixes);
      if (!call) return;
      const { rootTypeName, memberName, patchNode, argsNode } = call;
      const fullCallee = memberName ? `${rootTypeName}.${memberName}` : rootTypeName;

      const deprecatedBtn = FLUTTER_DEPRECATED_BUTTONS[rootTypeName];
      if (deprecatedBtn && (!memberName || memberName === 'icon')) {
        diagnostics.push({
          ruleId: deprecatedBtn.ruleId,
          category: 'migration',
          severity: 'warning',
          framework: 'flutter',
          filePath,
          message: `Deprecated Flutter "${fullCallee}" detected; migrate to "${deprecatedBtn.replacement}${memberName ? `.${memberName}` : ''}".`,
          span: offsetToSpan(content, patchNode.startIndex, patchNode.endIndex),
          fix: {
            start: patchNode.startIndex,
            end: patchNode.endIndex,
            replacement: deprecatedBtn.replacement,
            description: `Migrate ${rootTypeName} -> ${deprecatedBtn.replacement}`,
          },
        });
      }

      if (
        FLUTTER_RAW_ELEMENTS.has(rootTypeName) &&
        (!memberName || memberName === 'icon' || memberName === 'filled')
      ) {
        const insideDsDef = hasDartAncestorMatching(node, (a) => {
          if (a.type !== 'class_definition') return false;
          const className = a.childForFieldName('name')?.text ?? '';
          return /^_?DS[A-Z]/.test(className);
        });
        if (!insideDsDef) {
          const dsName = rootTypeName.includes('Text') ? 'DSTextField' : 'DSButton';
          diagnostics.push({
            ruleId: 'ds/no-raw-element',
            category: 'component-governance',
            severity: 'warning',
            framework: 'flutter',
            filePath,
            message: `Raw Flutter ${fullCallee}(...) bypasses Design System ${dsName}.`,
            suggestion: `Use ${dsName} from package:design_system/design_system.dart.`,
            span: offsetToSpan(content, patchNode.startIndex, patchNode.endIndex),
          });
        }
      }

      if (fullCallee === 'Color' || fullCallee === 'Color.fromARGB' || fullCallee === 'Color.fromRGBO') {
        const { isLiteral, opaqueHex } = extractColorArgHex(argsNode);
        if (isLiteral) {
          const matched = opaqueHex ? matchColorToken(opaqueHex, config.tokens) : null;
          diagnostics.push({
            ruleId: 'token/no-hardcoded-color',
            category: 'design-token',
            severity: 'warning',
            framework: 'flutter',
            filePath,
            message: `Hardcoded Flutter Color literal.${matched ? ` Matches token "${matched}".` : ' Use Theme.of(context).colorScheme or DSTokens.colors.'}`,
            span: offsetToSpan(content, patchNode.startIndex, argsNode.endIndex),
          });
        }
      }

      if (
        fullCallee === 'EdgeInsets.all' ||
        fullCallee === 'EdgeInsets.symmetric' ||
        fullCallee === 'EdgeInsets.only' ||
        fullCallee === 'EdgeInsets.fromLTRB'
      ) {
        const args = getDirectArguments(argsNode);
        for (const arg of args) {
          const numVal = extractNumericLiteral(arg);
          if (!numVal) continue;
          const token = matchSpacingToken(`${numVal}px`, config.tokens);
          if (token) {
            diagnostics.push({
              ruleId: 'token/no-hardcoded-spacing',
              category: 'design-token',
              severity: 'info',
              framework: 'flutter',
              filePath,
              message: `Hardcoded EdgeInsets spacing "${numVal}" matches Design System token "spacing.${token}".`,
              span: offsetToSpan(content, patchNode.startIndex, argsNode.endIndex),
            });
            break;
          }
        }
      }

      if (
        fullCallee === 'Image' ||
        fullCallee === 'Image.network' ||
        fullCallee === 'Image.asset' ||
        fullCallee === 'Image.file' ||
        fullCallee === 'Image.memory'
      ) {
        const args = getDirectArguments(argsNode);
        const hasLabel = args.some((arg) => {
          if (arg.type !== 'named_argument') return false;
          const label = arg.namedChild(0)?.text;
          const val = arg.namedChild(1);
          if (!val) return false;
          if (label === 'semanticLabel') {
            return val.type !== 'null_literal' && val.text !== "''" && val.text !== '""';
          }
          if (label === 'excludeFromSemantics') {
            return val.text === 'true';
          }
          return false;
        });
        if (!hasLabel && !isWrappedInSemanticsCall(node, flutterPrefixes)) {
          diagnostics.push({
            ruleId: 'a11y/flutter-image-label',
            category: 'accessibility',
            severity: 'warning',
            framework: 'flutter',
            filePath,
            message: 'Flutter Image should specify "semanticLabel" or "excludeFromSemantics: true" for screen readers.',
            span: offsetToSpan(content, patchNode.startIndex, patchNode.endIndex),
          });
        }
      }
    });
  } finally {
    tree.delete();
  }

  return diagnostics;
}

/**
 * Dart (Flutter & Flutter Web) AST adapter powered by `web-tree-sitter`.
 */
export const FlutterAdapter: FrameworkAdapter = {
  id: 'flutter',
  displayName: 'Flutter & Flutter Web (Dart)',
  extensions: ['.dart'],
  supports(filePath) {
    return filePath.endsWith('.dart');
  },
  async check(ctx: CheckContext) {
    return analyzeFlutter(ctx);
  },
  async migrate(ctx: MigrateContext) {
    const diagnostics = await analyzeFlutter(ctx);
    const patches: CodePatch[] = diagnostics.flatMap((d) => (d.fix ? [d.fix] : []));
    return { patches, diagnostics, usedLlmFallback: false };
  },
};
