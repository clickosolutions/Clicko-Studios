import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const connectionString = process.env.SOCIAL_DATABASE_URL?.trim();
if (!connectionString) throw new Error('SOCIAL_DATABASE_URL_REQUIRED');
if (process.env.NODE_ENV === 'production' && [...new URL(connectionString).searchParams.keys()].some(key=>/^(ssl|uselibpqcompat)/i.test(key)))
  throw new Error('SOCIAL_DATABASE_TLS_OVERRIDE_FORBIDDEN');
if (process.env.NODE_ENV === 'production' && process.env.SOCIAL_DATABASE_SSL === 'disable') throw new Error('SOCIAL_DATABASE_SSL_REQUIRED');

const versions = ['001_social_integrations', '002_social_analytics_snapshots',
  '003_social_connection_identity', '004_social_scheduled_publications','005_radar'];
const pool = new pg.Pool({
  connectionString,
  ssl: process.env.SOCIAL_DATABASE_SSL === 'disable' ? undefined : { rejectUnauthorized: true },
  max: 1,
  connectionTimeoutMillis: 10_000,
});

try {
  for (const version of versions) {
    const sql = await readFile(new URL('../server/integrations/migrations/'+version+'.sql', import.meta.url), 'utf8');
    await pool.query(sql);
    console.info('SOCIAL_MIGRATION_COMPLETE', { version });
  }
} catch (error) {
  // Never print database details containing the conflicting account identifiers.
  console.error('SOCIAL_MIGRATION_FAILED', {code: error.code || 'UNKNOWN'});
  process.exitCode=1;
} finally {
  await pool.end();
}
