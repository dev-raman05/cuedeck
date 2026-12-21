'use strict';

const path = require('path');
const { spawn } = require('child_process');

const electronPath = require('electron');
const projectDir = path.join(__dirname, '..');

const env = Object.assign({}, process.env, { CUEDECK_SMOKE: '1' });
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, [projectDir], {
  env: env,
  stdio: ['ignore', 'pipe', 'pipe']
});

child.stdout.on('data', (chunk) => process.stdout.write(chunk));
child.stderr.on('data', (chunk) => process.stderr.write(chunk));

child.on('error', (err) => {
  console.error('Failed to spawn Electron:', err);
  process.exit(1);
});

child.on('close', (code) => {
  process.exit(code === null ? 1 : code);
});
