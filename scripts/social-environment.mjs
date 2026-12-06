import { parse } from 'dotenv';

export const socialApplications = [
  ['Meta', 'META_APP_ID', 'META_APP_SECRET', 'META_REDIRECT_URI'],
  ['Google/YouTube', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'],
  ['X', 'X_CLIENT_ID', 'X_CLIENT_SECRET', 'X_REDIRECT_URI'],
  ['TikTok', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI'],
  ['LinkedIn', 'LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'LINKEDIN_REDIRECT_URI'],
  ['Threads', 'THREADS_APP_ID', 'THREADS_APP_SECRET', 'THREADS_REDIRECT_URI'],
  ['Pinterest', 'PINTEREST_APP_ID', 'PINTEREST_APP_SECRET', 'PINTEREST_REDIRECT_URI'],
];

export function socialApplicationOrigin(value) {
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash
      || url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('SOCIAL_ORIGIN_REQUIRES_HTTPS_OR_LOOPBACK_ORIGIN');
  }
  return url.origin;
}

/** Pure configuration planning. No credential values are returned in the report. */
export function planSocialEnvironment(source, requestedOrigin, { replaceOrigin = false, encryptionKey } = {}) {
  const origin = socialApplicationOrigin(requestedOrigin);
  const callback = `${origin}/api/integrations/oauth/callback`;
  const current = parse(source);
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source ? source.replace(/(?:\r?\n)+$/, '').split(/\r?\n/) : [];
  const changes = [];
  const put = (key, value) => {
    if (current[key] === value) return;
    const indices = lines.flatMap((line, i) => new RegExp(`^\\s*${key}\\s*=`).test(line) ? [i] : []);
    if (indices.length) {
      lines[indices[0]] = `${key}=${JSON.stringify(value)}`;
      for (const i of indices.slice(1).reverse()) lines.splice(i, 1);
    } else lines.push(`${key}=${JSON.stringify(value)}`);
    current[key] = value;
    changes.push(key);
  };
  const origins = [['PUBLIC_APP_URL', origin], ['APP_URL', origin], ...socialApplications.map(([, , , key]) => [key, callback])];
  const conflicts = origins.filter(([key, value]) => current[key]?.trim() && current[key] !== value).map(([key]) => key);
  if (conflicts.length && !replaceOrigin) {
    throw new Error(`SOCIAL_ORIGIN_REPLACEMENT_REQUIRES_FLAG:${conflicts.join(',')}`);
  }
  for (const [key, value] of origins) put(key, value);
  // Never rotate an existing encryption key: that would orphan stored tokens.
  if (!current.SOCIAL_TOKEN_ENCRYPTION_KEY?.trim() && encryptionKey) put('SOCIAL_TOKEN_ENCRYPTION_KEY', encryptionKey);
  return {
    content: `${lines.join(newline)}${newline}`,
    report: {
      origin, callback, changedKeys: changes,
      applications: socialApplications.map(([name, client, secret]) => ({
        name, hasClientId: Boolean(current[client]?.trim()), hasSecret: Boolean(current[secret]?.trim()),
        missing: [client, secret].filter(key => !current[key]?.trim()),
        liveValidation: 'not_performed',
      })),
      consentRequired: true,
    },
  };
}
