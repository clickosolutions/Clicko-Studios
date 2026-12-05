// Starts the Clicko Studios MCP server (stdio) with the project's Python environment.
// Used by .mcp.json; stdout carries the MCP protocol, so this script prints nothing itself.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const python = path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
if (!existsSync(python)) {
  console.error('CLICKO_PYTHON_VENV_REQUIRED: crie .venv e instale backend/requirements.txt e mcp-server/requirements.txt.');
  process.exit(1);
}
const child = spawn(python, [path.join(root, 'mcp-server', 'clicko_studios_mcp.py')], { cwd: root, stdio: 'inherit', windowsHide: true });
child.on('exit', code => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
