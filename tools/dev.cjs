const { existsSync } = require('node:fs');
const { spawn } = require('node:child_process');
const venv = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
const args = process.argv.slice(2).filter((v) => v !== '--strictPort');
if (!args.includes('--port')) args.push('--port', process.env.PORT || '8000');
const child = spawn(existsSync(venv) ? venv : 'python', ['-m', 'uvicorn', 'app.main:app', ...args], {
  stdio: 'inherit',
});
child.on('exit', (code) => process.exit(code || 0));
process.on('SIGTERM', () => child.kill());
