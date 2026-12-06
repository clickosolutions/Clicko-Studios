import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { planSocialEnvironment } from './social-environment.mjs';

const envFile = resolve('.env');
const args = process.argv.slice(2);
const appUrl = args.find(arg => !arg.startsWith('--')) || 'http://localhost:3000';
if (args.some(arg => arg.startsWith('--') && !['--dry-run', '--replace-origin'].includes(arg))) {
  throw new Error('SOCIAL_CONFIGURATION_UNKNOWN_OPTION');
}
const original = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
const { content, report } = planSocialEnvironment(original, appUrl, {
  replaceOrigin: args.includes('--replace-origin'), encryptionKey: randomBytes(32).toString('base64url'),
});
if (!args.includes('--dry-run') && content !== original) {
  // Keep a private recovery copy; neither this file nor .env is a deploy input.
  if (existsSync(envFile)) writeFileSync(`${envFile}.before-social-config.${Date.now()}.${randomBytes(4).toString('hex')}`, original, { flag: 'wx', mode: 0o600 });
  const pending = `${envFile}.pending.${randomBytes(8).toString('hex')}`;
  writeFileSync(pending, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  renameSync(pending, envFile);
}
console.log(JSON.stringify({ ...report, applied: !args.includes('--dry-run') }, null, 2));
