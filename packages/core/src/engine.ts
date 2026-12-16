import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type {
  DesignGuardConfig,
  Diagnostic,
  FileCheckResult,
  FileMigrateResult,
  FrameworkAdapter,
  FrameworkId,
  LLMProvider,
  MigrationTarget,
} from './types.js';
import { createDefaultConfig } from './config.js';
import { applyPatches } from './patcher.js';

/**
 * Central orchestrator for Design Guard checks, migrations, and adapter resolution.
 */
export class DesignGuardEngine {
  private readonly adapters = new Map<FrameworkId, FrameworkAdapter>();
  private readonly config: DesignGuardConfig;

  constructor(config?: DesignGuardConfig) {
    this.config = config ?? createDefaultConfig();
  }

  /**
   * Registers a framework adapter.
   */
  registerAdapter(adapter: FrameworkAdapter): this {
    this.adapters.set(adapter.id, adapter);
    return this;
  }

  /**
   * Returns all registered adapters.
   */
  getAdapters(): FrameworkAdapter[] {
    return [...this.adapters.values()];
  }

  /**
   * Resolves the best adapter for a file path + optional content.
   */
  resolveAdapter(
    filePath: string,
    content?: string,
    preferredFramework?: FrameworkId
  ): FrameworkAdapter | undefined {
    if (preferredFramework) {
      const explicit = this.adapters.get(preferredFramework);
      if (explicit) return explicit;
    }

    for (const adapter of this.adapters.values()) {
      if (adapter.supports(filePath, content)) {
        return adapter;
      }
    }
    return undefined;
  }

  /**
   * Filters disabled rules and applies severity overrides from config.
   */
  private applyRuleConfig(diagnostics: Diagnostic[]): Diagnostic[] {
    const disabled = new Set(this.config.disabledRules);
    return diagnostics
      .filter((d) => !disabled.has(d.ruleId))
      .map((d) => {
        const override = this.config.severityOverrides[d.ruleId];
        return override ? { ...d, severity: override } : d;
      });
  }

  /**
   * Checks raw source content for design-system, a11y, and SSR violations.
   */
  async checkContent(
    filePath: string,
    content: string,
    framework?: FrameworkId
  ): Promise<FileCheckResult | null> {
    const adapter = this.resolveAdapter(filePath, content, framework);
    if (!adapter) return null;

    const rawDiagnostics = await adapter.check({
      filePath,
      content,
      config: this.config,
      framework: adapter.id,
    });

    return {
      filePath,
      framework: adapter.id,
      diagnostics: this.applyRuleConfig(rawDiagnostics),
    };
  }

  /**
   * Walks a directory recursively and checks all supported files.
   */
  async checkDirectory(
    rootDir: string,
    framework?: FrameworkId
  ): Promise<FileCheckResult[]> {
    const files = await this.collectFiles(rootDir);
    const results: FileCheckResult[] = [];

    for (const filePath of files) {
      try {
        const content = await readFile(filePath, 'utf8');
        const result = await this.checkContent(filePath, content, framework);
        if (result) {
          results.push(result);
        }
      } catch (err) {
        const adapter = this.resolveAdapter(filePath, undefined, framework);
        results.push({
          filePath,
          framework: adapter?.id ?? framework ?? 'react',
          diagnostics: [
            {
              ruleId: 'core/file-read-error',
              category: 'component-governance',
              severity: 'warning',
              framework: adapter?.id ?? framework ?? 'react',
              filePath,
              message: `Skipped unreadable file: ${err instanceof Error ? err.message : String(err)}`,
              span: { start: 0, end: 0, line: 1, column: 1 },
            },
          ],
        });
      }
    }
    return results;
  }

  /**
   * Runs deterministic AST migration + optional LLM fallback on source content.
   */
  async migrateContent(
    filePath: string,
    content: string,
    target: MigrationTarget,
    llm?: LLMProvider
  ): Promise<FileMigrateResult | null> {
    const adapter = this.resolveAdapter(filePath, content, target.framework);
    if (!adapter) return null;

    const migration = await adapter.migrate({
      filePath,
      content,
      config: this.config,
      framework: adapter.id,
      target,
      llm,
    });

    const { updatedContent, applied } = applyPatches(content, migration.patches);

    return {
      filePath,
      framework: adapter.id,
      originalContent: content,
      updatedContent,
      appliedPatches: applied,
      diagnostics: this.applyRuleConfig(migration.diagnostics),
      usedLlmFallback: migration.usedLlmFallback,
    };
  }

  private async collectFiles(rootDir: string): Promise<string[]> {
    const collected: string[] = [];
    const ignored = new Set(this.config.ignorePaths);

    const walk = async (dir: string): Promise<void> => {
      const entries = await readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (ignored.has(entry.name)) continue;
        const fullPath = join(dir, entry.name);
        const rel = relative(rootDir, fullPath);
        if (ignored.has(rel)) continue;

        if (entry.isDirectory()) {
          await walk(fullPath);
        } else if (entry.isFile()) {
          const info = await stat(fullPath);
          if (info.size <= 1024 * 1024) {
            collected.push(fullPath);
          }
        }
      }
    };

    await walk(rootDir);
    return collected;
  }
}
