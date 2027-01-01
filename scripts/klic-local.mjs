import { spawn } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { delimiter, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

if (process.env.NODE_ENV === 'production') throw new Error('LOCAL_PROFILE_FORBIDDEN_IN_PRODUCTION');
const root = join(process.env.LOCALAPPDATA, 'Clicko', 'KlicPilot');
const model = join(root, 'Qwen3-0.6B-Q8_0.gguf');
const exe = join(root, 'runtime', 'llama-server.exe');
async function verify(file, expected) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== expected) throw new Error('KLIC_RUNTIME_CHECKSUM_INVALID');
}
await verify(exe, '2ca914e0b576d249209371cd22b0548ac18caf6845ffc4f797ad482bcfaef6bc');
await verify(model, '9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031');
const probe = createServer();
await new Promise((resolve, reject) => probe.once('error', reject).listen(0, '127.0.0.1', resolve));
const port = String(probe.address().port);
await new Promise(resolve => probe.close(resolve));
const key = randomBytes(32).toString('hex');
const engine = spawn(exe, ['-m', model, '--alias', 'klic-local', '--host', '127.0.0.1', '--port', port,
  '-c', '6144', '-np', '1', '-t', '3', '--no-webui', '--no-slots', '--reasoning', 'off', '--no-context-shift'],
  { windowsHide: true, stdio: 'ignore', cwd: root, env: { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, LLAMA_API_KEY: key } });
let app;
function stop() { app?.kill(); engine.kill(); }
process.once('exit', stop);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
engine.once('exit', () => { if (app?.exitCode === null) app.kill(); });
try {
  const deadline = Date.now() + 60000;
  while (true) {
    if (engine.exitCode !== null || engine.signalCode || Date.now() > deadline) throw new Error('KLIC_LOCAL_START_FAILED');
    const response = await fetch('http://127.0.0.1:' + port + '/v1/models', {
      headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(2000), redirect: 'error',
    }).catch(() => null);
    if (response?.ok && (await response.json()).data?.some(item => item.id === 'klic-local')) break;
    await delay(300);
  }
  const check = process.argv[2] === 'check';
  const media = join(root, 'ffmpeg');
  const env = { ...process.env };
  if (!check && ['ffmpeg.exe', 'ffprobe.exe'].every(name => existsSync(join(media, name)))) {
    const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH';
    env[pathKey] = [env[pathKey], media].filter(Boolean).join(delimiter);
  }
  const voice = existsSync(join(root,'voice','Scripts','python.exe'));
  if (voice) {
    const assets = join(root,'voice-assets');
    await verify(join(assets,'kokoro-v1.0.int8.onnx'),'6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb');
    await verify(join(assets,'voices-v1.0.bin'),'bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d');
    await verify(join(assets,'whisper','model.bin'),'d01c3014881c9c6f3133c182f3d2887eb6ca1c789a7538c5c007196857a0a6a9');
  }
  console.log('KLIC · Qwen3 local CPU · ' + (check ? 'teste isolado' : voice ? 'texto e voz' : 'conversa por texto'));
  app = spawn(process.execPath, check ? ['--import', 'tsx', 'scripts/check-klic-local.ts'] : ['scripts/dev-local.mjs'], {
    windowsHide: true, stdio: 'inherit', env: { ...env, NODE_ENV: check ? 'test' : 'development',
      CLICKO_NODE_OUTBOUND_ENABLED: 'false', CLICKO_PREVIEW_HOST: '127.0.0.1',
      KLIC_LOCAL_CHAT: 'true', KLIC_LOCAL_VOICE: String(voice), KLIC_LOCAL_PORT: port, KLIC_LOCAL_KEY: key },
  });
  process.exitCode = await new Promise(resolve => app.once('exit', code => resolve(code ?? 1)));
} finally { engine.kill(); }
