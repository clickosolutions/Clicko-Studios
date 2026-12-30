import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProductionEnvironment } from './production';

const keys = [
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI',
  'AUTH_DATABASE_URL','AUTH_MIGRATION_DATABASE_URL','AUTH_EMAIL_VERIFICATION_REQUIRED','AUTH_MAIL_VALIDATED',
  'NODE_ENV', 'PUBLIC_APP_URL', 'SOCIAL_STORAGE_DRIVER', 'SOCIAL_DATABASE_URL',
  'SOCIAL_DATABASE_SSL', 'SOCIAL_TOKEN_ENCRYPTION_KEY', 'META_APP_ID',
  'META_APP_SECRET', 'META_REDIRECT_URI',
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_SOLO', 'STRIPE_PRICE_TEAM', 'STRIPE_PRICE_BUSINESS',
];

function withEnvironment(values: Record<string, string | undefined>, action: () => void) {
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  try {
    keys.forEach(key => delete process.env[key]);
    Object.entries(values).forEach(([key, value]) => value === undefined ? delete process.env[key] : process.env[key] = value);
    action();
  } finally {
    previous.forEach((value, key) => value === undefined ? delete process.env[key] : process.env[key] = value);
  }
}

const valid = {
  AUTH_DATABASE_URL: 'postgresql://database.example.test/identity',
  NODE_ENV: 'production',
  PUBLIC_APP_URL: 'https://app.example.test',
  SOCIAL_STORAGE_DRIVER: 'postgres',
  SOCIAL_DATABASE_URL: 'postgresql://database.example.test/clicko',
  SOCIAL_DATABASE_SSL: 'require',
  SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 5).toString('base64url'),
};

test('production environment accepts a secure PostgreSQL configuration', () => {
  withEnvironment(valid, () => assert.doesNotThrow(validateProductionEnvironment));
});

test('YouTube production preflight requires the matching callback and a working token cipher', () => {
  const youtube = { ...valid, GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'fixture',
    GOOGLE_REDIRECT_URI: valid.PUBLIC_APP_URL + '/api/integrations/oauth/callback' };
  withEnvironment(youtube, () => assert.doesNotThrow(validateProductionEnvironment));
  withEnvironment({ ...youtube, SOCIAL_TOKEN_ENCRYPTION_KEY: undefined }, () =>
    assert.throws(validateProductionEnvironment, /SOCIAL_TOKEN_ENCRYPTION_KEY_REQUIRED/));
  withEnvironment({ ...youtube, SOCIAL_TOKEN_ENCRYPTION_KEY: 'invalid' }, () =>
    assert.throws(validateProductionEnvironment, /SOCIAL_TOKEN_ENCRYPTION_KEY_INVALID/));
  withEnvironment({ ...youtube, GOOGLE_REDIRECT_URI: valid.PUBLIC_APP_URL }, () =>
    assert.throws(validateProductionEnvironment, /GOOGLE_REDIRECT_URI_MISMATCH/));
});

test('identity requires a distinct database, runtime credentials and validated delivery when required',()=>{
  withEnvironment({...valid,AUTH_DATABASE_URL:'postgresql://other@database.example.test:5432/clicko'},()=>assert.throws(validateProductionEnvironment,/SEPARATION_REQUIRED/));
  withEnvironment({...valid,AUTH_MIGRATION_DATABASE_URL:valid.AUTH_DATABASE_URL},()=>assert.throws(validateProductionEnvironment,/MIGRATION_ROLE_FORBIDDEN/));
  withEnvironment({...valid,AUTH_EMAIL_VERIFICATION_REQUIRED:'true'},()=>assert.throws(validateProductionEnvironment,/AUTH_MAIL_NOT_VALIDATED/));
});

test('production environment rejects localhost and a non-PostgreSQL store', () => {
  withEnvironment({ ...valid, PUBLIC_APP_URL: 'http://localhost:3000', SOCIAL_STORAGE_DRIVER: 'json' }, () => {
    assert.throws(validateProductionEnvironment, /PUBLIC_APP_URL_HTTPS_REQUIRED.*PUBLIC_APP_URL_PUBLIC_HOST_REQUIRED.*SOCIAL_STORAGE_DRIVER_POSTGRES_REQUIRED/);
  });
});

test('production environment rejects partial provider credentials and callback drift', () => {
  withEnvironment({ ...valid, META_APP_ID: 'configured', META_APP_SECRET: 'configured', META_REDIRECT_URI: 'https://other.example.test/api/integrations/oauth/callback' }, () => {
    assert.throws(validateProductionEnvironment, /META_REDIRECT_URI_MISMATCH/);
  });
  withEnvironment({ ...valid, META_APP_ID: 'configured' }, () => {
    assert.throws(validateProductionEnvironment, /META_OAUTH_CONFIGURATION_INCOMPLETE/);
  });
});

test('production environment rejects a partial billing configuration', () => {
  withEnvironment({ ...valid, STRIPE_SECRET_KEY: 'configured' }, () => {
    assert.throws(validateProductionEnvironment, /STRIPE_BILLING_CONFIGURATION_INCOMPLETE/);
  });
  withEnvironment({ ...valid, STRIPE_SECRET_KEY: 'configured', STRIPE_WEBHOOK_SECRET: 'configured', STRIPE_PRICE_SOLO: 'price_solo', STRIPE_PRICE_TEAM: 'price_team', STRIPE_PRICE_BUSINESS: 'price_business' }, () => {
    assert.doesNotThrow(validateProductionEnvironment);
  });
});
