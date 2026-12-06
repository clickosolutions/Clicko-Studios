/** Loopback-only social validation. Use --require-login to restore the login gate. */
import 'dotenv/config';
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(project);
if (process.env.NODE_ENV === 'production') throw new Error('SOCIAL_VALIDATION_LOCAL_ONLY');
const origin = 'http://localhost:3000';
const studioPort = 8030;
const requireLogin = process.argv.includes('--require-login');
// This is a separate account/project store, not a conversion of the no-login preview.
const root = path.join(project, '.codex-runtime', 'social-auth-validation');
for (const candidate of [path.dirname(root), root]) {
  if (existsSync(candidate) && realpathSync(candidate) !== candidate) throw new Error('SOCIAL_VALIDATION_SYMLINK_FORBIDDEN');
}
for (const port of [3000, studioPort]) await new Promise((resolve, reject) => {
  const probe = createServer().once('error', reject).listen(port, '127.0.0.1', () => probe.close(resolve));
});
mkdirSync(root, { recursive: true });
function secret(filename) {
  const target = path.join(root, filename);
  if (existsSync(target) && realpathSync(target) !== target) throw new Error('SOCIAL_VALIDATION_SYMLINK_FORBIDDEN');
  try { writeFileSync(target, randomBytes(32).toString('base64url'), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  return readFileSync(target, 'utf8').trim();
}
const child = fork(path.join(project, 'server.ts'), [], {
  execArgv: ['--import', 'tsx'], windowsHide: true, stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
  env: {
    ...process.env, NODE_ENV: 'development', PORT: '3000', PUBLIC_APP_URL: origin, CLICKO_PREVIEW_HOST: '127.0.0.1', DISABLE_HMR: 'true',
    CLICKO_DEV_MODE: 'false', CLICKO_LOCAL_OWNER_MODE: 'false', CLICKO_DEV_AUTH_BYPASS: String(!requireLogin), CLICKO_DEV_AUTH_BYPASS_PROFILE: 'company', CLICKO_LOCAL_REQUIRE_LOGIN: String(requireLogin),
    CLICKO_LOCAL_DATA_DIR: root, CLICKO_GOVERNANCE_DATA_FILE: path.join(root, 'governance.json'),
    CLICKO_SOCIAL_DATA_FILE: path.join(root, 'social.json'), SOCIAL_STORAGE_DRIVER: 'json', SOCIAL_TOKEN_ENCRYPTION_KEY: secret('social-key'),
    CLICKO_KLIC_DATA_FILE: path.join(root, 'klic.json'), CLICKO_CONVERSATIONS_DIR: path.join(root, 'conversations'),
    CLICKO_RADAR_DATA_FILE: path.join(root, 'radar.json'),
    CLICKO_STUDIOS_ORIGIN: `http://127.0.0.1:${studioPort}`, CLICKO_STUDIOS_AUTOSTART: 'false',
    CLICKO_STUDIOS_DATA_DIR: path.join(root, 'studios'), CLICKO_STUDIOS_BRIDGE_SECRET: secret('bridge-key'),
    STUDIO_LLM_CREDENTIAL_KEY: secret('llm-credential-key'),
    CLICKO_NODE_OUTBOUND_ENABLED: 'false', STUDIO_NODE_OUTBOUND_ENABLED: 'false',
    SOCIAL_SCHEDULER_ENABLED: 'false',
    KLIC_GOOGLE_TTS_ENABLED: 'false', CLICKO_MOTION_GEMINI_EXPERIMENTAL: 'false',
    STUDIO_PRODUCTION_TEST_BUDGET_USD: '0', GEMINI_OUTBOUND_ENABLED: 'false', OPENAI_OUTBOUND_ENABLED: 'false',
  },
});
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  if (child.connected) child.send('shutdown');
  else child.kill();
  setTimeout(() => { if (child.exitCode === null) child.kill(); }, 20_000).unref();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
child.once('error', () => { console.error('SOCIAL_VALIDATION_START_FAILED'); process.exitCode = 1; });
child.once('exit', (code, signal) => {
  if (code || signal) console.error('SOCIAL_VALIDATION_SERVER_EXIT', { code, signal });
  process.exitCode = code || 0;
});
console.log(`Validação social local: ${origin}/dashboard | ${requireLogin ? 'login obrigatório' : 'acesso direto de desenvolvimento'} | sem publicação automática | IA paga desativada`);
