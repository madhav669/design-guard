import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ComponentSpec, DesignTokens, PresetName } from './types.js';
import { DEFAULT_COMPONENTS, DEFAULT_TOKENS } from './tokens.js';

export interface DesignPreset {
  name: PresetName;
  description: string;
  tokens: DesignTokens;
  components: ComponentSpec[];
  disabledRules?: string[];
}

export const PRESET_NAMES: readonly PresetName[] = [
  'default',
  'shadcn',
  'radix',
  'mui',
  'tailwind',
];

const SHADCN_COMPONENTS: ComponentSpec[] = [
  {
    name: 'Button',
    description: 'shadcn/ui Button primitive with CVA variants.',
    replacesRawElements: ['button'],
    allowedVariants: ['default', 'destructive', 'outline', 'secondary', 'ghost', 'link'],
    deprecatedProps: { isDisabled: 'disabled' },
    frameworks: ['react', 'nextjs'],
    importPath: {
      react: '@/components/ui/button',
      nextjs: '@/components/ui/button',
    },
  },
  {
    name: 'Input',
    description: 'shadcn/ui accessible form input.',
    replacesRawElements: ['input'],
    requiredProps: ['aria-label'],
    frameworks: ['react', 'nextjs'],
    importPath: {
      react: '@/components/ui/input',
      nextjs: '@/components/ui/input',
    },
  },
  {
    name: 'Label',
    description: 'shadcn/ui Radix-backed form label.',
    replacesRawElements: ['label'],
    frameworks: ['react', 'nextjs'],
    importPath: {
      react: '@/components/ui/label',
      nextjs: '@/components/ui/label',
    },
  },
  {
    name: 'Badge',
    description: 'shadcn/ui status badge.',
    allowedVariants: ['default', 'secondary', 'destructive', 'outline'],
    frameworks: ['react', 'nextjs'],
    importPath: {
      react: '@/components/ui/badge',
      nextjs: '@/components/ui/badge',
    },
  },
];

const RADIX_COMPONENTS: ComponentSpec[] = [
  {
    name: 'Button',
    description: 'Radix Themes Button component.',
    replacesRawElements: ['button'],
    allowedVariants: ['classic', 'solid', 'soft', 'surface', 'outline', 'ghost'],
    frameworks: ['react', 'nextjs'],
    importPath: {
      react: '@radix-ui/themes',
      nextjs: '@radix-ui/themes',
    },
  },
  {
    name: 'Text',
    description: 'Radix Themes Text primitive.',
    replacesRawElements: ['p', 'span'],
    frameworks: ['react', 'nextjs'],
    importPath: {
      react: '@radix-ui/themes',
      nextjs: '@radix-ui/themes',
    },
  },
  {
    name: 'Heading',
    description: 'Radix Themes Heading primitive.',
    replacesRawElements: ['h1', 'h2', 'h3'],
    frameworks: ['react', 'nextjs'],
    importPath: {
      react: '@radix-ui/themes',
      nextjs: '@radix-ui/themes',
    },
  },
];

const MUI_COMPONENTS: ComponentSpec[] = [
  {
    name: 'Button',
    description: 'Material UI Button component.',
    replacesRawElements: ['button'],
    allowedVariants: ['contained', 'outlined', 'text'],
    deprecatedProps: { isDisabled: 'disabled' },
    frameworks: ['react', 'nextjs'],
    importPath: {
      react: '@mui/material',
      nextjs: '@mui/material',
    },
  },
  {
    name: 'TextField',
    description: 'Material UI TextField input.',
    replacesRawElements: ['input'],
    allowedVariants: ['outlined', 'filled', 'standard'],
    frameworks: ['react', 'nextjs'],
    importPath: {
      react: '@mui/material',
      nextjs: '@mui/material',
    },
  },
  {
    name: 'Typography',
    description: 'Material UI Typography scale component.',
    replacesRawElements: ['p', 'h1', 'h2', 'h3'],
    allowedVariants: ['body1', 'body2', 'h1', 'h2', 'h3', 'h4', 'caption'],
    frameworks: ['react', 'nextjs'],
    importPath: {
      react: '@mui/material',
      nextjs: '@mui/material',
    },
  },
];

export const PRESETS: Record<PresetName, DesignPreset> = {
  default: {
    name: 'default',
    description: 'Built-in Design Guard starter registry (@ds/ui).',
    tokens: DEFAULT_TOKENS,
    components: DEFAULT_COMPONENTS,
  },
  shadcn: {
    name: 'shadcn',
    description: 'Zero-config preset for shadcn/ui + Tailwind CSS projects.',
    tokens: DEFAULT_TOKENS,
    components: SHADCN_COMPONENTS,
  },
  radix: {
    name: 'radix',
    description: 'Zero-config preset for @radix-ui/themes projects.',
    tokens: DEFAULT_TOKENS,
    components: RADIX_COMPONENTS,
  },
  mui: {
    name: 'mui',
    description: 'Zero-config preset for Material UI (@mui/material) projects.',
    tokens: DEFAULT_TOKENS,
    components: MUI_COMPONENTS,
  },
  tailwind: {
    name: 'tailwind',
    description: 'Pure Tailwind CSS preset enforcing tokens, arbitrary-value guard, and a11y without custom DS wrappers.',
    tokens: DEFAULT_TOKENS,
    components: [],
  },
};

export function isPresetName(value: string): value is PresetName {
  return (PRESET_NAMES as readonly string[]).includes(value);
}

export function getPreset(name: PresetName = 'default'): DesignPreset {
  return structuredClone(PRESETS[name] ?? PRESETS.default);
}

/**
 * Detects the best-matching built-in preset from `components.json` and `package.json`.
 */
export async function detectProjectPreset(rootDir: string): Promise<PresetName> {
  if (existsSync(join(rootDir, 'components.json'))) {
    return 'shadcn';
  }

  const pkgPath = join(rootDir, 'package.json');
  if (!existsSync(pkgPath)) {
    return 'default';
  }

  try {
    const pkg = JSON.parse(await readFile(pkgPath, 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };

    if ('@mui/material' in deps) return 'mui';
    if ('@radix-ui/themes' in deps) return 'radix';
    if ('class-variance-authority' in deps && 'tailwindcss' in deps) return 'shadcn';
    if ('tailwindcss' in deps) return 'tailwind';
  } catch {
    return 'default';
  }

  return 'default';
}
