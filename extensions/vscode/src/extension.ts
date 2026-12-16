import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import {
  LanguageClient,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
} from 'vscode-languageclient/node';

const execFileAsync = promisify(execFile);
const CONFIG_FILENAME = 'design-guard.config.json';
const INIT_DISMISSED_KEY = 'designGuardInitDismissed';

let client: LanguageClient | undefined;

function resolveCliInvocation(
  workspaceRoot: string | undefined,
  subcommandArgs: string[]
): { command: string; args: string[]; useShell: boolean } {
  const isWin = process.platform === 'win32';
  if (workspaceRoot) {
    const localBin = join(
      workspaceRoot,
      'node_modules',
      '.bin',
      isWin ? 'design-guard.cmd' : 'design-guard'
    );
    if (existsSync(localBin)) {
      return { command: localBin, args: subcommandArgs, useShell: isWin };
    }
  }
  return {
    command: isWin ? 'npx.cmd' : 'npx',
    args: ['-y', '@madhavsharmaofficial/design-guard', ...subcommandArgs],
    useShell: isWin,
  };
}

function startLsp(workspaceRoot?: string): void {
  if (client) return;
  const { command, args } = resolveCliInvocation(workspaceRoot, ['lsp', '--stdio']);

  const serverOptions: ServerOptions = {
    command,
    args,
    transport: TransportKind.stdio,
    options: process.platform === 'win32' ? { shell: true } : undefined,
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
      { scheme: 'file', language: 'dart' },
    ],
  };

  client = new LanguageClient('design-guard', 'Design Guard', serverOptions, clientOptions);
  void client.start().catch((err: unknown) => {
    client = undefined;
    const msg = err instanceof Error ? err.message : String(err);
    void vscode.window.showErrorMessage(`Design Guard Language Server failed to start: ${msg}`);
  });
}

export function activate(context: vscode.ExtensionContext): void {
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

  const initCmd = vscode.commands.registerCommand('design-guard.init', async () => {
    const targetRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!targetRoot) {
      void vscode.window.showWarningMessage(
        'Design Guard: Open a project folder before initializing.'
      );
      return;
    }

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Initializing Design Guard config...',
        cancellable: false,
      },
      async () => {
        try {
          const { command, args, useShell } = resolveCliInvocation(targetRoot, ['init']);
          await execFileAsync(command, args, {
            cwd: targetRoot,
            ...(useShell ? { shell: true } : {}),
          });
          startLsp(targetRoot);
          void vscode.window.showInformationMessage(
            'Design Guard initialized! Live AST checks and Quick Fixes are now active.'
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          void vscode.window.showErrorMessage(`Design Guard init failed: ${msg}`);
        }
      }
    );
  });
  context.subscriptions.push(initCmd);

  if (workspaceRoot && existsSync(join(workspaceRoot, CONFIG_FILENAME))) {
    startLsp(workspaceRoot);
    return;
  }

  const hasKnownProjectFile =
    workspaceRoot &&
    (existsSync(join(workspaceRoot, 'components.json')) ||
      existsSync(join(workspaceRoot, 'package.json')) ||
      existsSync(join(workspaceRoot, 'pubspec.yaml')));

  if (hasKnownProjectFile && !context.workspaceState.get<boolean>(INIT_DISMISSED_KEY)) {
    void vscode.window
      .showInformationMessage(
        'Design Guard: Initialize design-guard.config.json for live AST squigglies and Quick Fixes?',
        'Initialize',
        'Not now'
      )
      .then((choice) => {
        if (choice === 'Initialize') {
          void vscode.commands.executeCommand('design-guard.init');
        } else if (choice === 'Not now') {
          void context.workspaceState.update(INIT_DISMISSED_KEY, true);
        }
      });
  }
}

export function deactivate(): Thenable<void> | undefined {
  return client?.stop();
}
