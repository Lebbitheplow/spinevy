import { spawn } from 'node:child_process';

const run = (args: string[]) => spawn(process.execPath, args, { stdio: 'inherit' });
const jobs = [
  run(['--watch', '--env-file-if-exists=config/.env', 'src/server/main.ts']),
  run(['node_modules/vite/bin/vite.js', '--config', 'config/vite.config.ts']),
];
const stop = () => jobs.forEach((j) => j.kill());
jobs.forEach((j) => j.on('exit', stop));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
