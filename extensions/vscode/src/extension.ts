import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';
import {
  LanguageClient,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
} from 'vscode-languageclient/node';

let client: LanguageClient | undefined;

function resolveServerCommand(workspaceRoot?: string): { command: string; args: string[] } {
  const isWin = process.platform === 'win32';
  if (workspaceRoot) {
    const localBin = join(
      workspaceRoot,
      'node_modules',
      '.bin',
      isWin ? 'design-guard.cmd' : 'design-guard'
    );
    if (existsSync(localBin)) {
      return { command: localBin, args: ['lsp', '--stdio'] };
    }
  }
  return {
    command: isWin ? 'npx.cmd' : 'npx',
    args: ['-y', '@madhavsharmaofficial/design-guard', 'lsp', '--stdio'],
  };
}

export function activate(_context: vscode.ExtensionContext): void {
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const { command, args } = resolveServerCommand(workspaceRoot);

  const serverOptions: ServerOptions = {
    command,
    args,
    transport: TransportKind.stdio,
  };

  const clientOptions: LanguageClientOptions = {
    documentSelector: [
      { scheme: 'file', language: 'typescriptreact' },
      { scheme: 'file', language: 'javascriptreact' },
      { scheme: 'file', language: 'typescript' },
      { scheme: 'file', language: 'javascript' },
      { scheme: 'file', language: 'svelte' },
      { scheme: 'file', language: 'vue' },
      { scheme: 'file', language: 'swift' },
      { scheme: 'file', language: 'kotlin' },
    ],
  };

  client = new LanguageClient('design-guard', 'Design Guard', serverOptions, clientOptions);
  void client.start();
}

export function deactivate(): Thenable<void> | undefined {
  return client?.stop();
}
