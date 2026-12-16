import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { DesignGuardConfig } from './types.js';
import { DEFAULT_COMPONENTS, DEFAULT_TOKENS } from './tokens.js';
import { discoverProjectDesignSystem } from './discovery.js';

export const CONFIG_FILENAME = 'design-guard.config.json';

/**
 * Creates a default Design Guard configuration object.
 */
export function createDefaultConfig(): DesignGuardConfig {
  return {
    tokens: structuredClone(DEFAULT_TOKENS),
    components: structuredClone(DEFAULT_COMPONENTS),
    disabledRules: [],
    severityOverrides: {},
    ignorePaths: ['node_modules', 'dist', 'build', '.next', '.svelte-kit', '.git'],
  };
}

/**
 * Loads `design-guard.config.json` from a directory, merging with defaults.
 */
export async function loadConfig(rootDir: string): Promise<DesignGuardConfig> {
  const defaults = createDefaultConfig();
  const configPath = join(rootDir, CONFIG_FILENAME);

  if (!existsSync(configPath)) {
    return defaults;
  }

  const raw = await readFile(configPath, 'utf8');
  const parsed = JSON.parse(raw) as Partial<DesignGuardConfig>;

  return {
    tokens: {
      colors: { ...defaults.tokens.colors, ...(parsed.tokens?.colors ?? {}) },
      spacing: { ...defaults.tokens.spacing, ...(parsed.tokens?.spacing ?? {}) },
      radii: { ...defaults.tokens.radii, ...(parsed.tokens?.radii ?? {}) },
      typography: { ...defaults.tokens.typography, ...(parsed.tokens?.typography ?? {}) },
    },
    components: parsed.components ?? defaults.components,
    disabledRules: parsed.disabledRules ?? defaults.disabledRules,
    severityOverrides: parsed.severityOverrides ?? defaults.severityOverrides,
    ignorePaths: parsed.ignorePaths ?? defaults.ignorePaths,
  };
}

/**
 * Writes a starter `design-guard.config.json` to the target directory,
 * auto-merging discovered W3C DTCG tokens, CSS `@theme` vars, and local components.
 */
export async function writeDefaultConfig(
  rootDir: string,
  overwrite = false
): Promise<string> {
  const configPath = join(rootDir, CONFIG_FILENAME);
  if (existsSync(configPath) && !overwrite) {
    throw new Error(`${CONFIG_FILENAME} already exists at ${configPath}`);
  }
  const config = createDefaultConfig();
  const discovered = await discoverProjectDesignSystem(rootDir);
  if (discovered.sources.length > 0) {
    config.tokens = {
      colors: { ...config.tokens.colors, ...(discovered.tokens.colors ?? {}) },
      spacing: { ...config.tokens.spacing, ...(discovered.tokens.spacing ?? {}) },
      radii: { ...config.tokens.radii, ...(discovered.tokens.radii ?? {}) },
      typography: { ...config.tokens.typography, ...(discovered.tokens.typography ?? {}) },
    };
    const existingNames = new Set(config.components.map((c) => c.name));
    for (const comp of discovered.components) {
      if (!existingNames.has(comp.name)) {
        config.components.push(comp);
      }
    }
  }
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  return configPath;
}
