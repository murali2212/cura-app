// Editor hosts can export this variable for their own Electron-based tools.
// Passing it to our shell makes Electron run as Node instead of opening a window.
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');

let executable;
try {
  executable = require('electron');
  if (!existsSync(executable)) throw new Error('Missing Electron executable');
} catch {
  console.error('Electron is missing. From the repository root, run: node node_modules/electron/install.js');
  process.exit(1);
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(executable, process.argv.slice(2), { env, stdio: 'inherit', windowsHide: false });
child.on('error', (error) => { console.error(`Could not launch Electron: ${error.message}`); process.exitCode = 1; });
child.on('exit', (code) => { process.exitCode = code ?? 1; });
