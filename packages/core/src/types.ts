/**
 * Supported frontend and mobile UI frameworks.
 */
export type FrameworkId =
  | 'react'
  | 'nextjs'
  | 'react-native'
  | 'svelte'
  | 'vue'
  | 'swift'
  | 'kotlin'
  | 'flutter';

export type Severity = 'error' | 'warning' | 'info';

export type RuleCategory =
  | 'design-token'
  | 'component-governance'
  | 'accessibility'
  | 'ssr-safety'
  | 'migration';

/**
 * Character-offset span inside a source file.
 */
export interface SourceSpan {
  start: number;
  end: number;
  line: number;
  column: number;
}

/**
 * Deterministic text replacement patch.
 */
export interface CodePatch {
  start: number;
  end: number;
  replacement: string;
  description: string;
}

/**
 * A single rule violation or migration finding.
 */
export interface Diagnostic {
  ruleId: string;
  category: RuleCategory;
  severity: Severity;
  framework: FrameworkId;
  filePath: string;
  message: string;
  suggestion?: string;
  span: SourceSpan;
  fix?: CodePatch;
}

/**
 * Version migration target specified by the user.
 */
export interface MigrationTarget {
  framework: FrameworkId;
  fromVersion?: string;
  toVersion: string;
}

/**
 * Design token categories and values.
 */
export interface DesignTokens {
  colors: Record<string, string>;
  spacing: Record<string, string>;
  radii: Record<string, string>;
  typography: Record<string, string>;
}

/**
 * Approved component specification in the Design System Registry.
 */
export interface ComponentSpec {
  name: string;
  description: string;
  replacesRawElements?: string[];
  requiredProps?: string[];
  allowedProps?: string[];
  deprecatedProps?: Record<string, string>;
  allowedVariants?: string[];
  frameworks: FrameworkId[];
  importPath?: Partial<Record<FrameworkId, string>>;
}

export type PresetName = 'default' | 'shadcn' | 'radix' | 'mui' | 'tailwind';

/**
 * Full Design Guard configuration.
 */
export interface DesignGuardConfig {
  preset?: PresetName;
  tokens: DesignTokens;
  components: ComponentSpec[];
  disabledRules: string[];
  severityOverrides: Record<string, Severity>;
  ignorePaths: string[];
}

/**
 * Context passed into every framework adapter.
 */
export interface CheckContext {
  filePath: string;
  content: string;
  config: DesignGuardConfig;
  framework?: FrameworkId;
}

/**
 * Context passed into framework migration codemods.
 */
export interface MigrateContext extends CheckContext {
  target: MigrationTarget;
  llm?: LLMProvider;
}

/**
 * Result of checking a single file.
 */
export interface FileCheckResult {
  filePath: string;
  framework: FrameworkId;
  diagnostics: Diagnostic[];
}

/**
 * Result of migrating a single file.
 */
export interface FileMigrateResult {
  filePath: string;
  framework: FrameworkId;
  originalContent: string;
  updatedContent: string;
  appliedPatches: CodePatch[];
  diagnostics: Diagnostic[];
  usedLlmFallback: boolean;
}

/**
 * Pluggable framework adapter interface.
 */
export interface FrameworkAdapter {
  readonly id: FrameworkId;
  readonly displayName: string;
  readonly extensions: readonly string[];

  /**
   * Returns true if this adapter should handle the given file.
   */
  supports(filePath: string, content?: string): boolean;

  /**
   * Runs design-system, accessibility, and SSR-safety checks on a file.
   */
  check(ctx: CheckContext): Promise<Diagnostic[]>;

  /**
   * Runs deterministic AST codemods (plus optional LLM fallback) for a version target.
   */
  migrate(ctx: MigrateContext): Promise<{
    patches: CodePatch[];
    diagnostics: Diagnostic[];
    usedLlmFallback: boolean;
  }>;
}

/**
 * Pluggable LLM provider for ambiguous migrations and constrained component generation.
 */
export interface LLMProvider {
  readonly name: string;
  complete(prompt: string, systemPrompt?: string): Promise<string>;
}
