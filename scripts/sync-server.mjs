// Runs the Go sync server for `npm run dev`, with the app's own SYNC_SECRET.
import { spawn } from 'node:child_process';
import nextEnv from '@next/env';

nextEnv.loadEnvConfig(process.cwd(), true);

spawn('go', ['run', '.'], {
  cwd: 'sync-server',
  stdio: 'inherit',
  env: { SYNC_ALLOWED_ORIGINS: 'http://localhost:3001', ...process.env },
}).on('exit', (code) => process.exit(code ?? 1));
