import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const child = fork(fileURLToPath(new URL('../dist/server.js', import.meta.url)), [], {
  env: { ...process.env, NODE_ENV: 'production' }, stdio: 'inherit', windowsHide: true,
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  if (child.connected) child.send('shutdown');
});
child.once('exit', code => { process.exitCode = code ?? 1; });
