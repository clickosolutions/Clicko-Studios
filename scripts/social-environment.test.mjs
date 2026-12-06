import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'dotenv';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planSocialEnvironment, socialApplicationOrigin } from './social-environment.mjs';

test('social environment aligns all callbacks and both app origins without disclosing secrets', () => {
  const source = 'META_APP_ID="fixture-id"\r\nMETA_APP_SECRET="private-fixture-secret"\r\nSOCIAL_TOKEN_ENCRYPTION_KEY="existing-fixture-key"\r\n';
  const { content, report } = planSocialEnvironment(source, 'https://clicko.example', { encryptionKey: 'new-key-must-not-replace' });
  const env = parse(content);
  assert.equal(env.PUBLIC_APP_URL, 'https://clicko.example');
  assert.equal(env.APP_URL, env.PUBLIC_APP_URL);
  for (const key of ['META', 'GOOGLE', 'X', 'TIKTOK', 'LINKEDIN', 'THREADS', 'PINTEREST']) {
    assert.equal(env[`${key}_REDIRECT_URI`], 'https://clicko.example/api/integrations/oauth/callback');
  }
  assert.equal(env.META_APP_SECRET, 'private-fixture-secret');
  assert.equal(env.SOCIAL_TOKEN_ENCRYPTION_KEY, 'existing-fixture-key');
  assert.doesNotMatch(content, /new-key-must-not-replace/);
  assert.doesNotMatch(JSON.stringify(report), /private-fixture-secret|existing-fixture-key/);
  assert.equal(content.includes('\r\n'), true);
  assert.ok(report.applications.every(app => app.liveValidation === 'not_performed'));
});

test('changing an existing public origin requires an explicit replacement flag', () => {
  const source = 'PUBLIC_APP_URL=https://old.example\nMETA_REDIRECT_URI=https://old.example/api/integrations/oauth/callback\n';
  assert.throws(() => planSocialEnvironment(source, 'https://new.example'), /REQUIRES_FLAG/);
  const { content } = planSocialEnvironment(source, 'https://new.example', { replaceOrigin: true });
  assert.equal(parse(content).PUBLIC_APP_URL, 'https://new.example');
});

test('invalid origins, embedded credentials, public HTTP and non-root paths are rejected', () => {
  for (const value of ['http://public.example', 'https://user:password@public.example', 'https://public.example/path', 'https://public.example/?q=1', 'https://public.example/#fragment', 'file:///tmp/project', 'not a URL']) {
    assert.throws(() => socialApplicationOrigin(value));
  }
  assert.equal(socialApplicationOrigin('http://localhost:3000/'), 'http://localhost:3000');
  assert.equal(socialApplicationOrigin('http://127.0.0.1:3026'), 'http://127.0.0.1:3026');
});

test('environment planning is idempotent and removes conflicting duplicate entries on explicit replacement', () => {
  const source = 'APP_URL=https://old.example\nAPP_URL=https://other.example\n';
  const first = planSocialEnvironment(source, 'https://clicko.example', { replaceOrigin: true });
  const second = planSocialEnvironment(first.content, 'https://clicko.example');
  assert.equal(first.content, second.content);
  assert.equal(first.content.match(/^APP_URL=/gm).length, 1);
  assert.deepEqual(second.report.changedKeys, []);
});

test('CLI dry-run preserves the environment and applying a new origin keeps a private recovery copy', () => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'clicko-social-env-test-'));
  const original = 'META_APP_SECRET=fixture-private-secret\nSOCIAL_TOKEN_ENCRYPTION_KEY=fixture-existing-key\n';
  writeFileSync(path.join(cwd, '.env'), original, { mode: 0o600 });
  const script = fileURLToPath(new URL('./configure-social-env.mjs', import.meta.url));
  const run = args => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  const dry = run(['https://clicko.example', '--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(readFileSync(path.join(cwd, '.env'), 'utf8'), original);
  assert.deepEqual(readdirSync(cwd), ['.env']);
  const applied = run(['https://clicko.example']);
  assert.equal(applied.status, 0, applied.stderr);
  const backups = readdirSync(cwd).filter(file => file.startsWith('.env.before-social-config.'));
  assert.equal(backups.length, 1);
  assert.equal(readFileSync(path.join(cwd, backups[0]), 'utf8'), original);
  const env = parse(readFileSync(path.join(cwd, '.env'), 'utf8'));
  assert.equal(env.META_APP_SECRET, 'fixture-private-secret');
  assert.equal(env.SOCIAL_TOKEN_ENCRYPTION_KEY, 'fixture-existing-key');
  assert.equal(env.PUBLIC_APP_URL, 'https://clicko.example');
  assert.doesNotMatch(applied.stdout, /fixture-private-secret|fixture-existing-key/);
  assert.equal(run(['https://other.example']).status, 1);
  assert.equal(run(['https://other.example', '--replace-origin']).status, 0);
  assert.equal(readdirSync(cwd).filter(file => file.startsWith('.env.before-social-config.')).length, 2);
  assert.equal(readdirSync(cwd).some(file => file.startsWith('.env.pending.')), false);
});
