#!/usr/bin/env node
import { runCli } from './index.js';

const exitCode = await runCli(process.argv.slice(2));
if (process.argv[2] !== 'ui' && process.argv[2] !== 'mcp' && process.argv[2] !== 'lsp') {
  process.exit(exitCode);
}
