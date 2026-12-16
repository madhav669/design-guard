import { fileURLToPath } from 'node:url';
import type { Readable, Writable } from 'node:stream';
import {
  loadConfig,
  type CodePatch,
  type DesignGuardConfig,
  type Diagnostic as DgDiagnostic,
} from '@madhavsharmaofficial/design-guard-core';
import { createFullEngine } from '@madhavsharmaofficial/design-guard-mcp';

interface LspPosition {
  line: number;
  character: number;
}

interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

interface LspDiagnostic {
  range: LspRange;
  severity: number;
  code: string;
  source: string;
  message: string;
  data?: { fix?: CodePatch };
}

function lspPositionToOffset(text: string, pos: LspPosition): number {
  let line = 0;
  let idx = 0;
  while (line < pos.line && idx < text.length) {
    const nextNl = text.indexOf('\n', idx);
    if (nextNl === -1) {
      idx = text.length;
      break;
    }
    idx = nextNl + 1;
    line += 1;
  }
  return Math.min(text.length, idx + Math.max(0, pos.character));
}

function applyContentChanges(
  initialText: string,
  changes: Array<{ range?: LspRange; text?: string }>
): string {
  let text = initialText;
  for (const change of changes) {
    if (typeof change.text !== 'string') continue;
    if (change.range) {
      const start = lspPositionToOffset(text, change.range.start);
      const end = lspPositionToOffset(text, change.range.end);
      text = text.slice(0, start) + change.text + text.slice(end);
    } else {
      text = change.text;
    }
  }
  return text;
}

function offsetToLspPosition(text: string, offset: number): LspPosition {
  const clamped = Math.max(0, Math.min(offset, text.length));
  const slice = text.slice(0, clamped);
  const lines = slice.split('\n');
  return {
    line: lines.length - 1,
    character: lines[lines.length - 1]!.length,
  };
}

function uriToPath(uri: string): string {
  if (uri.startsWith('file://')) {
    try {
      return fileURLToPath(uri);
    } catch {
      return uri.slice('file://'.length);
    }
  }
  return uri;
}

function mapSeverity(severity: DgDiagnostic['severity']): number {
  if (severity === 'error') return 1;
  if (severity === 'warning') return 2;
  return 3;
}

function toLspDiagnostic(text: string, d: DgDiagnostic): LspDiagnostic {
  return {
    range: {
      start: offsetToLspPosition(text, d.span.start),
      end: offsetToLspPosition(text, d.span.end),
    },
    severity: mapSeverity(d.severity),
    code: d.ruleId,
    source: 'design-guard',
    message: d.suggestion ? `${d.message} (${d.suggestion})` : d.message,
    data: d.fix ? { fix: d.fix } : undefined,
  };
}

function writeLspMessage(output: Writable, payload: Record<string, unknown>): void {
  const json = JSON.stringify(payload);
  const byteLength = Buffer.byteLength(json, 'utf8');
  output.write(`Content-Length: ${byteLength}\r\n\r\n${json}`);
}

/**
 * Starts the Design Guard Language Server Protocol (LSP) server over stdio (or custom streams).
 */
export async function startLspServer(
  rootDir = process.cwd(),
  options: { input?: Readable; output?: Writable; config?: DesignGuardConfig } = {}
): Promise<{ close: () => void }> {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const config = options.config ?? (await loadConfig(rootDir));
  const engine = createFullEngine(config);
  const documents = new Map<string, string>();
  let shutdownRequested = false;
  let buffer = Buffer.alloc(0);

  async function validateAndPublish(uri: string, text: string): Promise<void> {
    const filePath = uriToPath(uri);
    const result = await engine.checkContent(filePath, text);
    const diagnostics = (result?.diagnostics ?? []).map((d) => toLspDiagnostic(text, d));
    writeLspMessage(output, {
      jsonrpc: '2.0',
      method: 'textDocument/publishDiagnostics',
      params: { uri, diagnostics },
    });
  }

  async function handleMessage(msg: Record<string, unknown>): Promise<void> {
    const id = msg.id;
    const method = msg.method as string | undefined;
    const params = (msg.params as Record<string, unknown> | undefined) ?? {};

    if (method === 'initialize') {
      writeLspMessage(output, {
        jsonrpc: '2.0',
        id,
        result: {
          capabilities: {
            textDocumentSync: 1,
            codeActionProvider: { codeActionKinds: ['quickfix'] },
          },
          serverInfo: { name: 'design-guard-lsp', version: '0.1.5' },
        },
      });
      return;
    }

    if (method === 'shutdown') {
      shutdownRequested = true;
      writeLspMessage(output, { jsonrpc: '2.0', id, result: null });
      return;
    }

    if (method === 'exit') {
      if (input === process.stdin) {
        process.exit(shutdownRequested ? 0 : 1);
      }
      return;
    }

    if (method === 'textDocument/didOpen') {
      const td = params.textDocument as { uri?: string; text?: string } | undefined;
      if (td?.uri && typeof td.text === 'string') {
        documents.set(td.uri, td.text);
        await validateAndPublish(td.uri, td.text);
      }
      return;
    }

    if (method === 'textDocument/didChange') {
      const td = params.textDocument as { uri?: string } | undefined;
      const changes =
        (params.contentChanges as Array<{ range?: LspRange; text?: string }> | undefined) ?? [];
      if (td?.uri && changes.length > 0) {
        const current = documents.get(td.uri) ?? '';
        const updated = applyContentChanges(current, changes);
        documents.set(td.uri, updated);
        await validateAndPublish(td.uri, updated);
      }
      return;
    }

    if (method === 'textDocument/didSave') {
      const td = params.textDocument as { uri?: string } | undefined;
      const text = (params.text as string | undefined) ?? (td?.uri ? documents.get(td.uri) : undefined);
      if (td?.uri && typeof text === 'string') {
        documents.set(td.uri, text);
        await validateAndPublish(td.uri, text);
      }
      return;
    }

    if (method === 'textDocument/didClose') {
      const td = params.textDocument as { uri?: string } | undefined;
      if (td?.uri) {
        documents.delete(td.uri);
        writeLspMessage(output, {
          jsonrpc: '2.0',
          method: 'textDocument/publishDiagnostics',
          params: { uri: td.uri, diagnostics: [] },
        });
      }
      return;
    }

    if (method === 'textDocument/codeAction') {
      const td = params.textDocument as { uri?: string } | undefined;
      const context = params.context as { diagnostics?: LspDiagnostic[] } | undefined;
      const text = td?.uri ? documents.get(td.uri) : undefined;
      const actions: Array<Record<string, unknown>> = [];

      if (td?.uri && typeof text === 'string') {
        for (const diag of context?.diagnostics ?? []) {
          const fix = diag.data?.fix;
          if (!fix) continue;
          actions.push({
            title: `Design Guard: ${fix.description}`,
            kind: 'quickfix',
            diagnostics: [diag],
            isPreferred: true,
            edit: {
              changes: {
                [td.uri]: [
                  {
                    range: {
                      start: offsetToLspPosition(text, fix.start),
                      end: offsetToLspPosition(text, fix.end),
                    },
                    newText: fix.replacement,
                  },
                ],
              },
            },
          });
        }
      }

      writeLspMessage(output, { jsonrpc: '2.0', id, result: actions });
      return;
    }

    if (id !== undefined) {
      writeLspMessage(output, { jsonrpc: '2.0', id, result: null });
    }
  }

  let processing = Promise.resolve();
  const onData = (chunk: Buffer): void => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) break;
      const headerStr = buffer.subarray(0, headerEnd).toString('ascii');
      const match = /Content-Length:\s*(\d+)/i.exec(headerStr);
      if (!match) {
        buffer = buffer.subarray(headerEnd + 4);
        continue;
      }
      const length = Number.parseInt(match[1]!, 10);
      const totalNeeded = headerEnd + 4 + length;
      if (buffer.length < totalNeeded) break;
      const bodyStr = buffer.subarray(headerEnd + 4, totalNeeded).toString('utf8');
      buffer = buffer.subarray(totalNeeded);
      try {
        const parsed = JSON.parse(bodyStr) as Record<string, unknown>;
        processing = processing.then(() => handleMessage(parsed)).catch(() => {});
      } catch {
        // Ignore malformed JSON frames
      }
    }
  };

  input.on('data', onData);
  return {
    close: () => {
      input.off('data', onData);
    },
  };
}
