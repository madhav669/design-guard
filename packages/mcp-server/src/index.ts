import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  DesignGuardEngine,
  createDefaultConfig,
  createEnvLLMProvider,
  type DesignGuardConfig,
  type Diagnostic,
  type FrameworkId,
  type LLMProvider,
} from '@madhavsharmaofficial/design-guard-core';
import {
  NextjsAdapter,
  ReactAdapter,
  ReactNativeAdapter,
} from '@madhavsharmaofficial/design-guard-adapter-react-family';
import { SvelteAdapter } from '@madhavsharmaofficial/design-guard-adapter-svelte';
import { VueAdapter } from '@madhavsharmaofficial/design-guard-adapter-vue';
import { KotlinAdapter, SwiftAdapter } from '@madhavsharmaofficial/design-guard-adapter-native';

const FRAMEWORK_VALUES = [
  'react',
  'nextjs',
  'react-native',
  'svelte',
  'vue',
  'swift',
  'kotlin',
] as const;

const DEFAULT_FILENAMES: Record<FrameworkId, string> = {
  react: 'Component.tsx',
  nextjs: 'app/Component.tsx',
  'react-native': 'Component.native.tsx',
  svelte: 'Component.svelte',
  vue: 'Component.vue',
  swift: 'Component.swift',
  kotlin: 'Component.kt',
};

/**
 * Creates a DesignGuardEngine pre-registered with all 7 framework adapters.
 * Specific adapters (Next.js, React Native) are registered before generic React.
 */
export function createFullEngine(config?: DesignGuardConfig): DesignGuardEngine {
  return new DesignGuardEngine(config ?? createDefaultConfig())
    .registerAdapter(NextjsAdapter)
    .registerAdapter(ReactNativeAdapter)
    .registerAdapter(ReactAdapter)
    .registerAdapter(SvelteAdapter)
    .registerAdapter(VueAdapter)
    .registerAdapter(SwiftAdapter)
    .registerAdapter(KotlinAdapter);
}

function buildStarterTemplate(name: string, framework: FrameworkId, description: string): string {
  switch (framework) {
    case 'nextjs':
      return `'use client';

import { Button, Text } from '@ds/ui';

export interface ${name}Props {
  title?: string;
  onAction?: () => void;
}

/** ${description} */
export function ${name}({ title = '${name}', onAction }: ${name}Props) {
  return (
    <section style={{ padding: 'var(--dg-spacing-4)', background: 'var(--dg-color-surface-50)' }}>
      <Text variant="heading-sm">{title}</Text>
      <Button variant="primary" onClick={onAction}>Continue</Button>
    </section>
  );
}
`;
    case 'react':
      return `import { Button, Text } from '@ds/ui';

export interface ${name}Props {
  title?: string;
  onAction?: () => void;
}

/** ${description} */
export function ${name}({ title = '${name}', onAction }: ${name}Props) {
  return (
    <div style={{ padding: 'var(--dg-spacing-4)', background: 'var(--dg-color-surface-50)' }}>
      <Text variant="heading-sm">{title}</Text>
      <Button variant="primary" onClick={onAction}>Continue</Button>
    </div>
  );
}
`;
    case 'react-native':
      return `import { View } from 'react-native';
import { Button, Text } from '@ds/native';

export interface ${name}Props {
  title?: string;
  onPress?: () => void;
}

export function ${name}({ title = '${name}', onPress }: ${name}Props) {
  return (
    <View>
      <Text variant="heading-sm">{title}</Text>
      <Button variant="primary" onClick={onPress} accessibilityLabel={title}>Continue</Button>
    </View>
  );
}
`;
    case 'svelte':
      return `<script lang="ts">
  import { Button, Text } from '@ds/svelte';
  let { title = '${name}' } = $props();
</script>

<section>
  <Text variant="heading-sm">{title}</Text>
  <Button variant="primary">Continue</Button>
</section>
`;
    case 'vue':
      return `<script setup lang="ts">
import { Button, Text } from '@ds/vue';
defineProps<{ title?: string }>();
</script>

<template>
  <section>
    <Text variant="heading-sm">{{ title ?? '${name}' }}</Text>
    <Button variant="primary">Continue</Button>
  </section>
</template>
`;
    case 'swift':
      return `import SwiftUI

struct ${name}: View {
  let title: String = "${name}"
  var body: some View {
    VStack {
      DSText(title, variant: .headingSm)
      DSButton("Continue", variant: .primary) { }
    }
  }
}
`;
    case 'kotlin':
      return `package com.ds.components

import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable

@Composable
fun ${name}(title: String = "${name}") {
  Column {
    DSText(text = title)
    DSButton(text = "Continue", onClick = {})
  }
}
`;
  }
}

export interface GuardedGenerationResult {
  code: string;
  framework: FrameworkId;
  autoFixedCount: number;
  remainingDiagnostics: Diagnostic[];
  usedLlm: boolean;
}

/**
 * Generates a component (using LLM if provided, or token-compliant template)
 * and runs it through Design Guard's AST check + auto-fix loop.
 */
export async function generateGuardedComponent(params: {
  name: string;
  framework: FrameworkId;
  description: string;
  config?: DesignGuardConfig;
  llm?: LLMProvider;
}): Promise<GuardedGenerationResult> {
  const config = params.config ?? createDefaultConfig();
  const engine = createFullEngine(config);
  const filePath = DEFAULT_FILENAMES[params.framework];

  let code: string;
  let usedLlm = false;

  if (params.llm) {
    usedLlm = true;
    const systemPrompt = [
      'You are a senior UI engineer generating a single component file.',
      `Target framework: ${params.framework}.`,
      `Approved components: ${JSON.stringify(config.components.map((c) => c.name))}.`,
      `Design tokens: ${JSON.stringify(config.tokens)}.`,
      'Return ONLY the raw source code without markdown fences.',
    ].join('\n');

    const raw = await params.llm.complete(
      `Create component "${params.name}" for ${params.framework}: ${params.description}`,
      systemPrompt
    );
    code = raw.replace(/^```[\w]*\n?/, '').replace(/\n?```$/, '').trim();
  } else {
    code = buildStarterTemplate(params.name, params.framework, params.description);
  }

  // Up to 2 deterministic AST auto-fix passes
  let autoFixedCount = 0;
  for (let pass = 0; pass < 2; pass++) {
    const mig = await engine.migrateContent(filePath, code, {
      framework: params.framework,
      toVersion: 'latest',
    });
    if (!mig || mig.appliedPatches.length === 0) break;
    autoFixedCount += mig.appliedPatches.length;
    code = mig.updatedContent;
  }

  const finalCheck = await engine.checkContent(filePath, code, params.framework);
  return {
    code,
    framework: params.framework,
    autoFixedCount,
    remainingDiagnostics: finalCheck?.diagnostics ?? [],
    usedLlm,
  };
}

/**
 * Creates a configured MCP server exposing Design Guard's token registry,
 * AST checker, migration codemods, and constrained component generator.
 */
export function createDesignGuardMcpServer(
  config?: DesignGuardConfig,
  llm?: LLMProvider
): McpServer {
  const activeConfig = config ?? createDefaultConfig();
  const engine = createFullEngine(activeConfig);
  const server = new McpServer({
    name: 'design-guard',
    version: '0.1.0',
  });

  server.tool(
    'list_design_tokens',
    'List all approved design tokens (colors, spacing, radii, typography) from the Design Guard registry.',
    {},
    async () => ({
      content: [{ type: 'text', text: JSON.stringify(activeConfig.tokens, null, 2) }],
    })
  );

  server.tool(
    'list_components',
    'List approved Design System components, required/deprecated props, and framework import paths.',
    {
      framework: z.enum(FRAMEWORK_VALUES).optional(),
    },
    async ({ framework }) => {
      const items = framework
        ? activeConfig.components.filter((c) => c.frameworks.includes(framework))
        : activeConfig.components;
      return {
        content: [{ type: 'text', text: JSON.stringify(items, null, 2) }],
      };
    }
  );

  server.tool(
    'check_code',
    'Run Design Guard AST checks (tokens, governance, accessibility, SSR safety) on a code snippet.',
    {
      filePath: z.string(),
      code: z.string(),
      framework: z.enum(FRAMEWORK_VALUES).optional(),
    },
    async ({ filePath, code, framework }) => {
      const result = await engine.checkContent(filePath, code, framework);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  server.tool(
    'migrate_code',
    'Run deterministic AST version migration and token auto-fixes on a code snippet.',
    {
      filePath: z.string(),
      code: z.string(),
      framework: z.enum(FRAMEWORK_VALUES),
      fromVersion: z.string().optional(),
      toVersion: z.string().default('latest'),
    },
    async ({ filePath, code, framework, fromVersion, toVersion }) => {
      const result = await engine.migrateContent(
        filePath,
        code,
        { framework, fromVersion, toVersion },
        llm
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  server.tool(
    'generate_guarded_component',
    'Generate a Design-System-compliant component and validate/auto-fix it via AST guardrails.',
    {
      name: z.string(),
      framework: z.enum(FRAMEWORK_VALUES),
      description: z.string(),
    },
    async ({ name, framework, description }) => {
      const result = await generateGuardedComponent({
        name,
        framework,
        description,
        config: activeConfig,
        llm,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  return server;
}

/**
 * Starts the Design Guard MCP server over stdio.
 */
export async function startMcpStdioServer(config?: DesignGuardConfig): Promise<void> {
  const llm = createEnvLLMProvider();
  const server = createDesignGuardMcpServer(config, llm);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
