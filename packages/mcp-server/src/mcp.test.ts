import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { LLMProvider } from '@madhavsharmaofficial/design-guard-core';
import {
  createDesignGuardMcpServer,
  generateGuardedComponent,
} from './index.js';

describe('@madhavsharmaofficial/design-guard-mcp', () => {
  it('auto-fixes LLM-generated component violations via the AST guardrail loop', async () => {
    const mockLlm: LLMProvider = {
      name: 'mock-llm',
      async complete() {
        return `
import { Button } from '@ds/ui';
export function PromoBanner() {
  return (
    <div style={{ background: '#3b82f6' }}>
      <Button isDisabled variant="primary">Claim</Button>
    </div>
  );
}`;
      },
    };

    const result = await generateGuardedComponent({
      name: 'PromoBanner',
      framework: 'react',
      description: 'Promotional banner',
      llm: mockLlm,
    });

    assert.equal(result.usedLlm, true);
    assert.ok(result.autoFixedCount >= 2);
    assert.ok(result.code.includes('var(--dg-color-primary-500)'));
    assert.ok(result.code.includes('disabled'));
    assert.ok(!result.code.includes('isDisabled'));
  });

  it('serves MCP tools end-to-end over InMemoryTransport', async () => {
    const server = createDesignGuardMcpServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await server.connect(serverTransport);
    const client = new Client({ name: 'test-client', version: '0.1.0' });
    await client.connect(clientTransport);

    const tools = await client.listTools();
    const toolNames = tools.tools.map((t) => t.name);
    assert.ok(toolNames.includes('list_design_tokens'));
    assert.ok(toolNames.includes('check_code'));
    assert.ok(toolNames.includes('migrate_code'));
    assert.ok(toolNames.includes('generate_guarded_component'));

    const checkRes = await client.callTool({
      name: 'check_code',
      arguments: {
        filePath: 'Counter.svelte',
        framework: 'svelte',
        code: '<script>export let x = 1;</script><button>Go</button>',
      },
    });
    const text = (checkRes.content as Array<{ type: string; text: string }>)[0].text;
    const parsed = JSON.parse(text);
    assert.equal(parsed.framework, 'svelte');
    assert.ok(parsed.diagnostics.length >= 2);

    const tokensRes = await client.callTool({ name: 'list_design_tokens', arguments: {} });
    const tokensJson = JSON.parse((tokensRes.content as Array<{ type: string; text: string }>)[0].text);
    assert.ok(tokensJson.colors['primary-500']);

    const compRes = await client.callTool({
      name: 'list_components',
      arguments: { framework: 'react' },
    });
    const compJson = JSON.parse((compRes.content as Array<{ type: string; text: string }>)[0].text);
    assert.ok(Array.isArray(compJson));
    assert.ok(compJson.some((c: { name: string }) => c.name === 'Button'));

    const migrateRes = await client.callTool({
      name: 'migrate_code',
      arguments: {
        filePath: 'Btn.tsx',
        framework: 'react',
        code: `<Button isDisabled variant="primary">Hi</Button>`,
      },
    });
    const migrateJson = JSON.parse((migrateRes.content as Array<{ type: string; text: string }>)[0].text);
    assert.ok(migrateJson.updatedContent.includes('disabled'));

    await client.close();
    await server.close();
  });
});
