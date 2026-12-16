import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { ComponentSpec, DesignTokens, FrameworkId } from './types.js';

export interface DiscoveredDesignSystem {
  tokens: Partial<DesignTokens>;
  components: ComponentSpec[];
  sources: string[];
}

function walkDtcgObject(
  obj: Record<string, unknown>,
  prefix: string[],
  out: DesignTokens,
  inheritedType?: string
): void {
  const currentType = typeof obj.$type === 'string' ? obj.$type : inheritedType;
  if ('$value' in obj && (typeof obj.$value === 'string' || typeof obj.$value === 'number')) {
    const val = String(obj.$value).trim();
    const key = prefix.join('-');
    const rootKey = prefix[0]?.toLowerCase() ?? '';
    if (currentType === 'color' || rootKey === 'color' || rootKey === 'colors') {
      out.colors[key.replace(/^colors?-/i, '')] = val;
    } else if (rootKey === 'radius' || rootKey === 'radii') {
      out.radii[key.replace(/^radi(?:us|i)-/i, '')] = val;
    } else if (currentType === 'dimension' || rootKey === 'spacing' || rootKey === 'space') {
      out.spacing[key.replace(/^spac(?:ing|e)-/i, '')] = val;
    } else if (currentType === 'fontFamily' || rootKey === 'typography' || rootKey === 'font') {
      out.typography[key.replace(/^(?:typography|font)-/i, '')] = val;
    }
    return;
  }

  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith('$') || !v || typeof v !== 'object' || Array.isArray(v)) continue;
    walkDtcgObject(v as Record<string, unknown>, [...prefix, k], out, currentType);
  }
}

function parseCssThemeVariables(css: string, out: DesignTokens): boolean {
  let found = false;
  const varRe = /--(color|spacing|radius|font)-([a-zA-Z0-9_-]+)\s*:\s*([^;}\n]+);/g;
  let match: RegExpExecArray | null;
  while ((match = varRe.exec(css)) !== null) {
    const category = match[1]!;
    const name = match[2]!;
    const value = match[3]!.trim();
    if (!value) continue;
    found = true;
    if (category === 'color') out.colors[name] = value;
    else if (category === 'spacing') out.spacing[name] = value;
    else if (category === 'radius') out.radii[name] = value;
    else if (category === 'font') out.typography[name] = value;
  }
  return found;
}

function inferFrameworksForExt(ext: string): FrameworkId[] {
  if (ext === '.svelte') return ['svelte'];
  if (ext === '.vue') return ['vue'];
  return ['react', 'nextjs'];
}

/**
 * Discovers W3C DTCG token JSON files, Tailwind v4 `@theme` / `:root` CSS variables,
 * and local `src/components` modules to populate `design-guard.config.json` automatically.
 */
export async function discoverProjectDesignSystem(rootDir: string): Promise<DiscoveredDesignSystem> {
  const tokens: DesignTokens = { colors: {}, spacing: {}, radii: {}, typography: {} };
  const components: ComponentSpec[] = [];
  const sources: string[] = [];

  const dtcgCandidates = [
    'tokens.json',
    'design-tokens.json',
    'src/tokens.json',
    'tokens/tokens.json',
  ];
  for (const rel of dtcgCandidates) {
    const full = join(rootDir, rel);
    if (!existsSync(full)) continue;
    try {
      const parsed = JSON.parse(await readFile(full, 'utf8')) as Record<string, unknown>;
      walkDtcgObject(parsed, [], tokens);
      sources.push(rel);
    } catch {
      // Ignore invalid JSON token candidates
    }
  }

  const cssCandidates = [
    'app.css',
    'src/app.css',
    'src/index.css',
    'src/globals.css',
    'app/globals.css',
    'styles/globals.css',
  ];
  for (const rel of cssCandidates) {
    const full = join(rootDir, rel);
    if (!existsSync(full)) continue;
    try {
      const css = await readFile(full, 'utf8');
      if (parseCssThemeVariables(css, tokens)) {
        sources.push(rel);
      }
    } catch {
      // Ignore unreadable CSS files
    }
  }

  const compDir = join(rootDir, 'src', 'components');
  if (existsSync(compDir)) {
    try {
      const entries = await readdir(compDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const ext = extname(entry.name);
        if (!['.tsx', '.jsx', '.svelte', '.vue'].includes(ext)) continue;
        const base = entry.name.slice(0, -ext.length);
        if (!/^[A-Z][A-Za-z0-9]*$/.test(base)) continue;
        const frameworks = inferFrameworksForExt(ext);
        components.push({
          name: base,
          importPath: Object.fromEntries(frameworks.map((f) => [f, `@/components/${base}`])),
          frameworks,
          description: `Auto-discovered local component from src/components/${entry.name}`,
        });
      }
      if (components.length > 0) sources.push('src/components');
    } catch {
      // Ignore directory read errors
    }
  }

  return { tokens, components, sources };
}
