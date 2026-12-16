import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { DesignGuardConfig, PresetName } from './types.js';
import { discoverProjectDesignSystem } from './discovery.js';
import { detectProjectPreset, getPreset } from './presets.js';

export const CONFIG_FILENAME = 'design-guard.config.json';

/**
 * Creates a default Design Guard configuration object for the given preset.
 */
export function createDefaultConfig(presetName: PresetName = 'default'): DesignGuardConfig {
  const preset = getPreset(presetName);
  return {
    ...(presetName !== 'default' ? { preset: presetName } : {}),
    tokens: preset.tokens,
    components: preset.components,
    disabledRules: preset.disabledRules ?? [],
    severityOverrides: {},
    ignorePaths: ['node_modules', 'dist', 'build', '.next', '.svelte-kit', '.git'],
  };
}

/**
 * Loads `design-guard.config.json` from a directory, merging with preset & defaults.
 */
export async function loadConfig(rootDir: string): Promise<DesignGuardConfig> {
  const configPath = join(rootDir, CONFIG_FILENAME);

  if (!existsSync(configPath)) {
    return createDefaultConfig();
  }

  const raw = await readFile(configPath, 'utf8');
  const parsedRaw = JSON.parse(raw) as unknown;
  if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
    throw new Error(`Invalid ${CONFIG_FILENAME} at ${configPath}: expected a JSON object`);
  }
  const parsed = parsedRaw as Partial<DesignGuardConfig>;
  const defaults = createDefaultConfig(parsed.preset ?? 'default');
  const parsedTokens = parsed.tokens && typeof parsed.tokens === 'object' ? parsed.tokens : undefined;

  return {
    ...(parsed.preset ? { preset: parsed.preset } : {}),
    tokens: {
      colors: { ...defaults.tokens.colors, ...(parsedTokens?.colors ?? {}) },
      spacing: { ...defaults.tokens.spacing, ...(parsedTokens?.spacing ?? {}) },
      radii: { ...defaults.tokens.radii, ...(parsedTokens?.radii ?? {}) },
      typography: { ...defaults.tokens.typography, ...(parsedTokens?.typography ?? {}) },
    },
    components: Array.isArray(parsed.components) ? parsed.components : defaults.components,
    disabledRules: Array.isArray(parsed.disabledRules) ? parsed.disabledRules : defaults.disabledRules,
    severityOverrides:
      parsed.severityOverrides && typeof parsed.severityOverrides === 'object' && !Array.isArray(parsed.severityOverrides)
        ? parsed.severityOverrides
        : defaults.severityOverrides,
    ignorePaths: Array.isArray(parsed.ignorePaths) ? parsed.ignorePaths : defaults.ignorePaths,
  };
}

/**
 * Writes a starter `design-guard.config.json` to the target directory,
 * auto-detecting stack presets (`shadcn`, `radix`, `mui`, `tailwind`) and
 * auto-merging discovered W3C DTCG tokens, CSS `@theme` vars, and local components.
 */
export async function writeDefaultConfig(
  rootDir: string,
  overwrite = false,
  preset?: PresetName
): Promise<string> {
  const configPath = join(rootDir, CONFIG_FILENAME);
  if (existsSync(configPath) && !overwrite) {
    throw new Error(`${CONFIG_FILENAME} already exists at ${configPath}`);
  }
  const resolvedPreset = preset ?? (await detectProjectPreset(rootDir));
  const config = createDefaultConfig(resolvedPreset);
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
