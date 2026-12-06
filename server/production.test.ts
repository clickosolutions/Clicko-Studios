import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { validateProductionEnvironment } from './production';

const keys = [
  'NODE_ENV', 'PUBLIC_APP_URL', 'SOCIAL_STORAGE_DRIVER', 'SOCIAL_DATABASE_URL',
  'SOCIAL_DATABASE_SSL', 'SOCIAL_TOKEN_ENCRYPTION_KEY', 'META_APP_ID',
  'META_APP_SECRET', 'META_REDIRECT_URI',
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_SOLO', 'STRIPE_PRICE_TEAM', 'STRIPE_PRICE_BUSINESS',
  'CLICKO_DEV_MODE', 'CLICKO_LOCAL_OWNER_MODE', 'CLICKO_DEV_AUTH_BYPASS', 'VERCEL',
  'CLICKO_RATE_LIMIT_SECRET', 'CLICKO_TRUST_PROXY', 'AUTH_DEV_EXPOSE_TOKENS',
  'CLICKO_DEPLOYMENT_MODE', 'CLICKO_PERSISTENT_DATA_DIR', 'CLICKO_GOVERNANCE_DATA_FILE', 'CLICKO_KLIC_DATA_FILE', 'CLICKO_CONVERSATIONS_DIR', 'WEB_CONCURRENCY', 'NODE_APP_INSTANCE',
  ...['GOOGLE', 'TIKTOK', 'LINKEDIN', 'PINTEREST', 'THREADS', 'X'].flatMap(provider =>
    provider === 'TIKTOK' ? ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI']
      : provider === 'PINTEREST' || provider === 'THREADS' ? [`${provider}_APP_ID`, `${provider}_APP_SECRET`, `${provider}_REDIRECT_URI`]
        : [`${provider}_CLIENT_ID`, `${provider}_CLIENT_SECRET`, `${provider}_REDIRECT_URI`]),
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
  NODE_ENV: 'production',
  CLICKO_RATE_LIMIT_SECRET: 'offline-fixture-secret-not-for-deployment',
  CLICKO_DEPLOYMENT_MODE:'single-instance-durable',
  CLICKO_PERSISTENT_DATA_DIR:path.resolve('.production-fixture-private'),
  CLICKO_GOVERNANCE_DATA_FILE:path.resolve('.production-fixture-private/governance.json'),
  CLICKO_KLIC_DATA_FILE:path.resolve('.production-fixture-private/klic.json'),
  CLICKO_CONVERSATIONS_DIR:path.resolve('.production-fixture-private/conversations'),
  PUBLIC_APP_URL: 'https://app.example.test',
  SOCIAL_STORAGE_DRIVER: 'postgres',
  SOCIAL_DATABASE_URL: 'postgresql://database.example.test/clicko',
  SOCIAL_DATABASE_SSL: 'require',
  SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 5).toString('base64url'),
};

test('production environment accepts a secure PostgreSQL configuration', () => {
  withEnvironment(valid, () => assert.doesNotThrow(validateProductionEnvironment));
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

test('an inactive provider with only a default callback does not disable configured providers', () => {
  withEnvironment({ ...valid, TIKTOK_REDIRECT_URI: 'http://localhost:3000/api/integrations/oauth/callback' }, () => {
    assert.doesNotThrow(validateProductionEnvironment);
  });
});

test('production never accepts the development authentication bypass', () => {
  withEnvironment({ ...valid, CLICKO_DEV_AUTH_BYPASS: 'true' }, () => {
    assert.throws(validateProductionEnvironment, /DEV_AUTH_BYPASS_FORBIDDEN_IN_PRODUCTION/);
  });
});

test('Vercel cannot deploy the current filesystem governance as durable identity storage', () => {
  withEnvironment({ ...valid, VERCEL: '1' }, () => {
    assert.throws(validateProductionEnvironment, /VERCEL_DURABLE_GOVERNANCE_NOT_IMPLEMENTED/);
  });
});
test('production refuses transient or multi-instance governance and public storage',()=>{
  withEnvironment({...valid,CLICKO_DEPLOYMENT_MODE:undefined,WEB_CONCURRENCY:'2'},()=>assert.throws(validateProductionEnvironment,/SINGLE_INSTANCE_DURABLE_MODE_REQUIRED.*MULTIPLE_GOVERNANCE_PROCESSES_FORBIDDEN/));
  withEnvironment({...valid,CLICKO_GOVERNANCE_DATA_FILE:path.resolve('public/governance.json')},()=>assert.throws(validateProductionEnvironment,/CLICKO_GOVERNANCE_DATA_FILE_PERSISTENT_PATH_REQUIRED/));
});
