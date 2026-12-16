import {
  Project,
  ScriptKind,
  SyntaxKind,
  type JsxAttribute,
  type JsxOpeningElement,
  type JsxSelfClosingElement,
  type SourceFile,
} from 'ts-morph';
import {
  matchColorToken,
  matchSpacingToken,
  offsetToSpan,
  type CodePatch,
  type ComponentSpec,
  type Diagnostic,
  type FrameworkId,
  type MigrationTarget,
  type LLMProvider,
  type DesignGuardConfig,
} from '@madhavsharmaofficial/design-guard-core';

type JsxElementLike = JsxOpeningElement | JsxSelfClosingElement;

const sharedProject = new Project({
  useInMemoryFileSystem: true,
  compilerOptions: {
    allowJs: true,
    jsx: 4, // ReactJSX
  },
});

let fileCounter = 0;

/**
 * Parses source text into an isolated in-memory ts-morph SourceFile.
 */
export function parseTsxSource(filePath: string, content: string): SourceFile {
  const ext = filePath.endsWith('.jsx')
    ? '.jsx'
    : filePath.endsWith('.js')
      ? '.js'
      : filePath.endsWith('.ts')
        ? '.ts'
        : '.tsx';
  const virtualPath = `/__dg_${++fileCounter}${ext}`;
  const kind =
    ext === '.jsx'
      ? ScriptKind.JSX
      : ext === '.js'
        ? ScriptKind.JS
        : ext === '.ts'
          ? ScriptKind.TS
          : ScriptKind.TSX;

  return sharedProject.createSourceFile(virtualPath, content, {
    overwrite: true,
    scriptKind: kind,
  });
}

function getAttributeName(attr: JsxAttribute): string {
  return attr.getNameNode().getText();
}

function getJsxElements(sourceFile: SourceFile): JsxElementLike[] {
  return [
    ...sourceFile.getDescendantsOfKind(SyntaxKind.JsxOpeningElement),
    ...sourceFile.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement),
  ];
}

function findReplacingComponent(
  tagName: string,
  framework: FrameworkId,
  components: ComponentSpec[]
): ComponentSpec | undefined {
  return components.find(
    (c) =>
      c.frameworks.includes(framework) &&
      c.replacesRawElements?.includes(tagName)
  );
}

function findComponentByName(
  tagName: string,
  framework: FrameworkId,
  components: ComponentSpec[]
): ComponentSpec | undefined {
  return components.find(
    (c) => c.frameworks.includes(framework) && c.name === tagName
  );
}

function hasAttribute(el: JsxElementLike, name: string): boolean {
  return el
    .getAttributes()
    .some((a) => a.getKind() === SyntaxKind.JsxAttribute && getAttributeName(a as JsxAttribute) === name);
}

function getAttributeStringValue(el: JsxElementLike, name: string): string | null {
  for (const attr of el.getAttributes()) {
    if (attr.getKind() === SyntaxKind.JsxAttribute) {
      const jsxAttr = attr as JsxAttribute;
      if (getAttributeName(jsxAttr) === name) {
        const init = jsxAttr.getInitializer();
        if (!init) continue;
        if (init.getKind() === SyntaxKind.StringLiteral) {
          return init.getText().slice(1, -1);
        }
        if (init.getKind() === SyntaxKind.JsxExpression) {
          const expr = init.asKindOrThrow(SyntaxKind.JsxExpression).getExpression();
          if (
            expr &&
            (expr.getKind() === SyntaxKind.StringLiteral ||
              expr.getKind() === SyntaxKind.NoSubstitutionTemplateLiteral)
          ) {
            return expr.getText().slice(1, -1);
          }
        }
      }
    }
  }
  return null;
}

/**
 * Checks whether `'use client'` or `'use server'` directive is present at file top.
 */
export function hasUseClientDirective(sourceFile: SourceFile): boolean {
  const statements = sourceFile.getStatements();
  if (statements.length === 0) return false;
  const firstText = statements[0].getText().trim();
  return firstText === `'use client';` || firstText === `"use client";` || firstText === `'use client'` || firstText === `"use client"`;
}

/**
 * Shared AST analyzer for React, Next.js, and React Native.
 */
export function analyzeJsxFamily(
  framework: FrameworkId,
  filePath: string,
  content: string,
  config: DesignGuardConfig
): Diagnostic[] {
  const sourceFile = parseTsxSource(filePath, content);
  const diagnostics: Diagnostic[] = [];
  const elements = getJsxElements(sourceFile);

  const rnRawElements: Record<string, string> = {
    TouchableOpacity: 'Button',
    Pressable: 'Button',
    TextInput: 'Input',
  };

  const aliasToComponentName = new Map<string, string>();
  for (const imp of sourceFile.getImportDeclarations()) {
    for (const named of imp.getNamedImports()) {
      const alias = named.getAliasNode()?.getText();
      if (alias) {
        aliasToComponentName.set(alias, named.getName());
      }
    }
  }

  const isDsPrimitiveFile = /(?:^|[/\\])components[/\\]ui[/\\]/.test(filePath);
  const isOgImageFile =
    /(?:^|[/\\])(?:api[/\\]og|opengraph-image|twitter-image)/.test(filePath) ||
    sourceFile
      .getImportDeclarations()
      .some((imp) => imp.getModuleSpecifierValue() === 'next/og');

  for (const el of elements) {
    const tagNode = el.getTagNameNode();
    const tagName = tagNode.getText();
    const tagStart = tagNode.getStart();
    const tagEnd = tagNode.getEnd();
    const isHiddenInput =
      tagName === 'input' && getAttributeStringValue(el, 'type') === 'hidden';
    const hasSpreadAttr = el
      .getAttributes()
      .some((a) => a.getKind() === SyntaxKind.JsxSpreadAttribute);

    // 1. Raw element governance (skip hidden form inputs and internal DS UI primitive definitions)
    if (framework === 'react-native' && rnRawElements[tagName]) {
      diagnostics.push({
        ruleId: 'ds/no-raw-element',
        category: 'component-governance',
        severity: 'warning',
        framework,
        filePath,
        message: `Raw <${tagName}> bypasses the Design System <${rnRawElements[tagName]}> primitive.`,
        suggestion: `Import <${rnRawElements[tagName]}> from @ds/native for consistent touch targets and tokens.`,
        span: offsetToSpan(content, tagStart, tagEnd),
      });
    } else if (!isHiddenInput && !isDsPrimitiveFile) {
      const replacement = findReplacingComponent(tagName, framework, config.components);
      if (replacement) {
        diagnostics.push({
          ruleId: 'ds/no-raw-element',
          category: 'component-governance',
          severity: 'warning',
          framework,
          filePath,
          message: `Raw <${tagName}> bypasses Design System <${replacement.name}>.`,
          suggestion: `Use <${replacement.name}> from ${replacement.importPath?.[framework] ?? '@ds/ui'}.`,
          span: offsetToSpan(content, tagStart, tagEnd),
        });
      }
    }

    // 2. Deprecated DS props
    const canonicalTagName = aliasToComponentName.get(tagName) ?? tagName;
    const dsComp = findComponentByName(canonicalTagName, framework, config.components);
    if (dsComp) {
      const allowedSet = dsComp.allowedProps
        ? new Set([
            ...dsComp.allowedProps,
            ...(dsComp.requiredProps ?? []),
            ...Object.keys(dsComp.deprecatedProps ?? {}),
            'key',
            'ref',
            'children',
            'className',
            'style',
            'id',
          ])
        : null;

      for (const attr of el.getAttributes()) {
        if (attr.getKind() !== SyntaxKind.JsxAttribute) continue;
        const jsxAttr = attr as JsxAttribute;
        const attrNameNode = jsxAttr.getNameNode();
        const attrName = attrNameNode.getText();
        const nextProp = dsComp.deprecatedProps?.[attrName];
        if (nextProp) {
          diagnostics.push({
            ruleId: 'ds/deprecated-prop',
            category: 'component-governance',
            severity: 'warning',
            framework,
            filePath,
            message: `Prop "${attrName}" on <${tagName}> is deprecated; use "${nextProp}".`,
            span: offsetToSpan(content, attrNameNode.getStart(), attrNameNode.getEnd()),
            fix: {
              start: attrNameNode.getStart(),
              end: attrNameNode.getEnd(),
              replacement: nextProp,
              description: `Rename prop ${attrName} -> ${nextProp}`,
            },
          });
        }

        if (
          dsComp.allowedVariants &&
          attrName === 'variant' &&
          jsxAttr.getInitializer()?.getKind() === SyntaxKind.StringLiteral
        ) {
          const val = jsxAttr.getInitializer()!.asKindOrThrow(SyntaxKind.StringLiteral).getLiteralValue();
          if (!dsComp.allowedVariants.includes(val)) {
            diagnostics.push({
              ruleId: 'ds/invalid-variant',
              category: 'component-governance',
              severity: 'warning',
              framework,
              filePath,
              message: `Unknown variant "${val}" on <${tagName}>. Allowed variants: ${dsComp.allowedVariants.join(', ')}.`,
              span: offsetToSpan(content, jsxAttr.getStart(), jsxAttr.getEnd()),
            });
          }
        }

        if (
          allowedSet &&
          !allowedSet.has(attrName) &&
          !attrName.startsWith('data-') &&
          !attrName.startsWith('aria-')
        ) {
          diagnostics.push({
            ruleId: 'ds/no-unknown-prop',
            category: 'component-governance',
            severity: 'warning',
            framework,
            filePath,
            message: `Unknown prop "${attrName}" on <${tagName}> is not in approved Design System props (${[...allowedSet].join(', ')}).`,
            span: offsetToSpan(content, attrNameNode.getStart(), attrNameNode.getEnd()),
          });
        }
      }
    }

    // 3. Accessibility checks
    if (framework === 'react-native') {
      if (
        (tagName === 'Image' || tagName === 'Pressable' || tagName === 'TouchableOpacity') &&
        !hasAttribute(el, 'accessibilityLabel') &&
        !hasAttribute(el, 'accessible')
      ) {
        diagnostics.push({
          ruleId: 'a11y/native-accessibility-label',
          category: 'accessibility',
          severity: 'warning',
          framework,
          filePath,
          message: `<${tagName}> is missing an "accessibilityLabel" prop for screen readers (TalkBack/VoiceOver).`,
          span: offsetToSpan(content, tagStart, tagEnd),
        });
      }
    } else {
      if (tagName === 'img' && !hasAttribute(el, 'alt')) {
        diagnostics.push({
          ruleId: 'a11y/img-alt',
          category: 'accessibility',
          severity: 'error',
          framework,
          filePath,
          message: '<img> element must have an "alt" attribute.',
          span: offsetToSpan(content, tagStart, tagEnd),
        });
      }

      if ((tagName === 'div' || tagName === 'span') && hasAttribute(el, 'onClick') && !hasAttribute(el, 'role')) {
        diagnostics.push({
          ruleId: 'a11y/no-clickable-div',
          category: 'accessibility',
          severity: 'warning',
          framework,
          filePath,
          message: `Non-semantic <${tagName} onClick={...}> breaks keyboard navigation and bypasses Design System <Button>.`,
          suggestion: 'Use Design System <Button> or semantic <button type="button">.',
          span: offsetToSpan(content, tagStart, tagEnd),
        });
      }

      const isWrappedInLabel = el.getAncestors().some((a) => {
        if (a.getKind() !== SyntaxKind.JsxElement) return false;
        const openerTag = a.asKindOrThrow(SyntaxKind.JsxElement).getOpeningElement().getTagNameNode().getText();
        return openerTag === 'label' || openerTag === 'Label';
      });
      if (
        tagName === 'input' &&
        !isHiddenInput &&
        !hasSpreadAttr &&
        !isWrappedInLabel &&
        !hasAttribute(el, 'aria-label') &&
        !hasAttribute(el, 'aria-labelledby') &&
        !hasAttribute(el, 'id')
      ) {
        diagnostics.push({
          ruleId: 'a11y/input-label',
          category: 'accessibility',
          severity: 'warning',
          framework,
          filePath,
          message: '<input> should have "aria-label", "aria-labelledby", or an associated "id".',
          span: offsetToSpan(content, tagStart, tagEnd),
        });
      }

      if (tagName === 'a' && getAttributeStringValue(el, 'target') === '_blank') {
        const rel = getAttributeStringValue(el, 'rel') ?? '';
        if (!rel.includes('noopener')) {
          diagnostics.push({
            ruleId: 'security/no-target-blank-without-noopener',
            category: 'accessibility',
            severity: 'warning',
            framework,
            filePath,
            message: 'External <a target="_blank"> should include rel="noopener noreferrer".',
            span: offsetToSpan(content, tagStart, tagEnd),
          });
        }
      }

      // Next.js specific element checks
      if (framework === 'nextjs') {
        if (tagName === 'img') {
          diagnostics.push({
            ruleId: 'next/no-img-element',
            category: 'ssr-safety',
            severity: 'warning',
            framework,
            filePath,
            message: 'Prefer "next/image" <Image> over raw <img> for automatic optimization and LCP.',
            span: offsetToSpan(content, tagStart, tagEnd),
          });
        }
        if (tagName === 'a') {
          const href = getAttributeStringValue(el, 'href');
          if (href && href.startsWith('/') && !href.startsWith('//')) {
            diagnostics.push({
              ruleId: 'next/no-html-link-for-pages',
              category: 'ssr-safety',
              severity: 'warning',
              framework,
              filePath,
              message: `Internal route "${href}" should use "next/link" <Link> instead of <a>.`,
              span: offsetToSpan(content, tagStart, tagEnd),
            });
          }
        }
      }
    }
  }

  // 4. Hardcoded hex colors & px spacing in string literals (inline styles / StyleSheet / Tailwind arbitrary)
  for (const strNode of sourceFile.getDescendantsOfKind(SyntaxKind.StringLiteral)) {
    const raw = strNode.getLiteralValue();
    const start = strNode.getStart();
    const end = strNode.getEnd();

    // Hex color check (skip Tailwind arbitrary classes like bg-[#hex] and Satori next/og image routes)
    const hexMatch = raw.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/);
    const isTailwindArbitraryHex = /\[#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\]/.test(raw);
    if (hexMatch && !isTailwindArbitraryHex && !isOgImageFile) {
      const matchedToken = matchColorToken(hexMatch[0], config.tokens);
      const tokenHint = matchedToken
        ? `Matches design token "${matchedToken}" (${config.tokens.colors[matchedToken]}).`
        : 'Define or reference a semantic color token instead of a raw hex literal.';
      const fix: CodePatch | undefined =
        matchedToken && raw.trim() === hexMatch[0] && framework !== 'react-native'
          ? {
              start,
              end,
              replacement: `'var(--dg-color-${matchedToken})'`,
              description: `Replace ${hexMatch[0]} with CSS token var(--dg-color-${matchedToken})`,
            }
          : undefined;

      diagnostics.push({
        ruleId: 'token/no-hardcoded-color',
        category: 'design-token',
        severity: 'warning',
        framework,
        filePath,
        message: `Hardcoded color "${hexMatch[0]}" detected. ${tokenHint}`,
        span: offsetToSpan(content, start, end),
        fix,
      });
    }

    // Raw px spacing inside style property assignments
    const parentProp = strNode.getParentIfKind(SyntaxKind.PropertyAssignment);
    if (parentProp) {
      const propName = parentProp.getName();
      if (/^(padding|margin|gap|top|left|right|bottom)/.test(propName)) {
        const pxMatch = raw.trim().match(/^(\d+px)$/);
        if (pxMatch) {
          const spacingToken = matchSpacingToken(pxMatch[1], config.tokens);
          if (spacingToken) {
            diagnostics.push({
              ruleId: 'token/no-hardcoded-spacing',
              category: 'design-token',
              severity: 'info',
              framework,
              filePath,
              message: `Hardcoded spacing "${pxMatch[1]}" on "${propName}" matches token "spacing.${spacingToken}".`,
              span: offsetToSpan(content, start, end),
              fix:
                framework !== 'react-native'
                  ? {
                      start,
                      end,
                      replacement: `'var(--dg-spacing-${spacingToken})'`,
                      description: `Replace ${pxMatch[1]} with spacing token ${spacingToken}`,
                    }
                  : undefined,
            });
          }
        }
      }
    }
  }

  // 4b. Tailwind arbitrary values in JSX className / class (e.g. bg-[#3b82f6], p-[16px], rounded-[8px])
  for (const attr of sourceFile.getDescendantsOfKind(SyntaxKind.JsxAttribute)) {
    const attrName = attr.getNameNode().getText();
    if (attrName !== 'className' && attrName !== 'class') continue;
    const init = attr.getInitializer();
    if (!init || init.getKind() !== SyntaxKind.StringLiteral) continue;
    const strNode = init.asKindOrThrow(SyntaxKind.StringLiteral);
    const raw = strNode.getLiteralValue();
    const contentStart = strNode.getStart() + 1;

    const twRe = /\b(bg|text|border|ring|fill|stroke|p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|rounded)-\[(#[0-9a-fA-F]{3,6}|\d+(?:px|rem))\]/g;
    let twMatch: RegExpExecArray | null;
    while ((twMatch = twRe.exec(raw)) !== null) {
      const fullCls = twMatch[0];
      const prefix = twMatch[1]!;
      const value = twMatch[2]!;
      const absStart = contentStart + twMatch.index;
      const absEnd = absStart + fullCls.length;

      let replacementCls: string | undefined;
      if (value.startsWith('#')) {
        const token = matchColorToken(value, config.tokens);
        if (token) replacementCls = `${prefix}-${token}`;
      } else if (prefix === 'rounded') {
        const radiusEntry = Object.entries(config.tokens.radii).find(
          ([, v]) => v.toLowerCase() === value.toLowerCase()
        );
        if (radiusEntry) replacementCls = `rounded-${radiusEntry[0]}`;
      } else {
        const spacingToken = matchSpacingToken(value, config.tokens);
        if (spacingToken) replacementCls = `${prefix}-${spacingToken}`;
      }

      diagnostics.push({
        ruleId: 'tailwind/no-arbitrary-value',
        category: 'design-token',
        severity: 'warning',
        framework,
        filePath,
        message: `Tailwind arbitrary class "${fullCls}" bypasses theme tokens.${replacementCls ? ` Use "${replacementCls}".` : ''}`,
        span: offsetToSpan(content, absStart, absEnd),
        fix: replacementCls
          ? {
              start: absStart,
              end: absEnd,
              replacement: replacementCls,
              description: `Replace ${fullCls} with ${replacementCls}`,
            }
          : undefined,
      });
    }
  }

  // 5. Next.js SSR safety: browser globals without 'use client' or typeof guard
  if (framework === 'nextjs' && !hasUseClientDirective(sourceFile)) {
    const browserGlobals = new Set(['window', 'document', 'localStorage', 'sessionStorage']);
    for (const ident of sourceFile.getDescendantsOfKind(SyntaxKind.Identifier)) {
      const name = ident.getText();
      if (!browserGlobals.has(name)) continue;

      const parent = ident.getParent();
      // Ignore `typeof window`
      if (parent && parent.getKind() === SyntaxKind.TypeOfExpression) continue;
      // Ignore property access keys like `obj.window`
      if (
        parent &&
        parent.getKind() === SyntaxKind.PropertyAccessExpression &&
        parent.getFirstChild() !== ident
      ) {
        continue;
      }

      // Check if inside useEffect(...)
      const insideUseEffect = ident
        .getAncestors()
        .some(
          (a) =>
            a.getKind() === SyntaxKind.CallExpression &&
            a.getFirstChild()?.getText() === 'useEffect'
        );
      if (insideUseEffect) continue;

      diagnostics.push({
        ruleId: 'next/ssr-browser-global',
        category: 'ssr-safety',
        severity: 'error',
        framework,
        filePath,
        message: `Browser global "${name}" accessed without "'use client'" directive or typeof guard (unsafe in Next.js SSR/RSC).`,
        span: offsetToSpan(content, ident.getStart(), ident.getEnd()),
        fix: {
          start: 0,
          end: 0,
          replacement: `'use client';\n\n`,
          description: `Add 'use client' directive for SSR safety`,
        },
      });
      break; // Emit once per file for clean patching
    }
  }

  return diagnostics;
}

/**
 * Shared migration codemodder for React, Next.js, and React Native.
 */
export async function migrateJsxFamily(
  framework: FrameworkId,
  filePath: string,
  content: string,
  config: DesignGuardConfig,
  target: MigrationTarget,
  llm?: LLMProvider
): Promise<{
  patches: CodePatch[];
  diagnostics: Diagnostic[];
  usedLlmFallback: boolean;
}> {
  const sourceFile = parseTsxSource(filePath, content);
  const diagnostics = analyzeJsxFamily(framework, filePath, content, config);
  const patches: CodePatch[] = [];

  // Apply deterministic fixes from diagnostics (deprecated props, SSR 'use client', etc.)
  for (const d of diagnostics) {
    if (d.fix) {
      patches.push(d.fix);
    }
  }

  // Framework-specific deterministic version codemods
  if (framework === 'nextjs') {
    for (const imp of sourceFile.getImportDeclarations()) {
      const mod = imp.getModuleSpecifierValue();
      if (mod === 'next/legacy/image') {
        const modNode = imp.getModuleSpecifier();
        patches.push({
          start: modNode.getStart(),
          end: modNode.getEnd(),
          replacement: `'next/image'`,
          description: 'Migrate next/legacy/image -> next/image',
        });
      }
    }

    // Next 15/16 async dynamic APIs check (cookies(), headers())
    const toMajor = Number.parseInt(target.toVersion.replace(/[^0-9]/g, ''), 10);
    if (Number.isNaN(toMajor) || toMajor >= 15 || target.toVersion === 'latest') {
      for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
        const exprText = call.getExpression().getText();
        if (exprText === 'cookies' || exprText === 'headers') {
          const parent = call.getParent();
          if (parent && parent.getKind() !== SyntaxKind.AwaitExpression) {
            patches.push({
              start: call.getStart(),
              end: call.getEnd(),
              replacement: `await ${call.getText()}`,
              description: `Await async ${exprText}() for Next.js ${target.toVersion}`,
            });
          }
        }
      }
    }
  }

  if (framework === 'react-native') {
    for (const imp of sourceFile.getImportDeclarations()) {
      if (imp.getModuleSpecifierValue() === 'react-native') {
        const named = imp.getNamedImports();
        const asyncStorage = named.find((n) => n.getName() === 'AsyncStorage');
        if (asyncStorage) {
          diagnostics.push({
            ruleId: 'rn/deprecated-async-storage',
            category: 'migration',
            severity: 'error',
            framework,
            filePath,
            message: `AsyncStorage was removed from 'react-native'; migrate to '@react-native-async-storage/async-storage'.`,
            span: offsetToSpan(content, asyncStorage.getStart(), asyncStorage.getEnd()),
          });
        }
      }
    }
  }

  let usedLlmFallback = false;
  if (llm && patches.length === 0 && target.fromVersion) {
    // Optional LLM fallback hook when no deterministic patches applied
    usedLlmFallback = true;
    await llm.complete(
      `Review this ${framework} file for migration from ${target.fromVersion} to ${target.toVersion}:\n${content.slice(0, 2000)}`
    );
  }

  return { patches, diagnostics, usedLlmFallback };
}
