#!/usr/bin/env node
import { startMcpStdioServer } from './index.js';

startMcpStdioServer().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
