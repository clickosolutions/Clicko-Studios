import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { createTokenCipherFromEnvironment } from './integrations/crypto';
import { identityConfig } from './security/identity';
import { mailSettings } from './security/authMail';

const providerVariables = [
  ['META', 'META_APP_ID', 'META_APP_SECRET', 'META_REDIRECT_URI'],
  ['GOOGLE', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'],
  ['TIKTOK', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI'],
  ['THREADS', 'THREADS_APP_ID', 'THREADS_APP_SECRET', 'THREADS_REDIRECT_URI'],
  ['X', 'X_CLIENT_ID', 'X_CLIENT_SECRET', 'X_REDIRECT_URI'],
] as const;

const configured = (key: string) => Boolean(process.env[key]?.trim());
function hasCredentials(name: typeof providerVariables[number][0]) {
  return providerVariables.some(([provider, ...keys]) => provider === name && keys.every(configured));
}

// Render starts the replacement before stopping its predecessor. While the
// predecessor owns the database, expose liveness only, never readiness or data.
export function trialHandoff(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.path === '/api/health' && (req.method === 'GET' || req.method === 'HEAD'))
    return res.status(200).json({status:'starting', ready:false});
  res.setHeader('Retry-After', '5');
  return res.status(503).json({code:'IDENTITY_HANDOFF'});
}

// The preview may connect accounts but must never expose publishing endpoints.
const previewProviders = { facebook: 'META', instagram: 'META', tiktok: 'TIKTOK', x: 'X', threads: 'THREADS' } as const;
export function youtubeTrialRoute(path: string, method?: string) {
  // Only expose authenticated reads. Scheduling, delivery and the worker stay off in trial.
  if (method === 'GET' && (path === '/integrations/publications/scheduled' ||
    path === '/integrations/analytics/snapshots' ||
    /^\/integrations\/connections\/[a-zA-Z0-9_-]{1,128}\/analytics$/.test(path))) return true;
  const social = /^\/integrations\/([a-z]+)\/(authorize|status|sync|test|refresh|disconnect)$/.exec(path);
  if (social && Object.hasOwn(previewProviders, social[1])) {
    return hasCredentials(previewProviders[social[1] as keyof typeof previewProviders]);
  }
  return /^\/(health|ready|ready\/youtube)$/.test(path)
    || /^\/governance\/(auth\/(session(\/workspace)?|login|signup|logout|preferences|forgot-password|reset-password|verify-email)|billing\/(catalog|status|free)|session|workspace|workspaces\/register|plans|subscription|usage|users|licenses|approvals|audit-logs)$/.test(path)
    || /^\/integrations\/(connections|providers|oauth\/(callback|selections)|youtube\/(authorize|status|resources|sync|test|refresh|disconnect))$/.test(path)
    || (path === '/integrations/instagram/linked-profile' && hasCredentials('META'));
}

export function validateProductionEnvironment() {
  if (process.env.NODE_ENV === 'production' && process.env.CLICKO_DEV_MODE === 'true') throw new Error('DEV_FORBIDDEN_IN_PRODUCTION');
  if (process.env.NODE_ENV !== 'production') return;

  const failures: string[] = [];
  if (process.env.CLICKO_YOUTUBE_TRIAL === 'true' &&
      (!hasCredentials('GOOGLE') ||
       process.env.PUBLIC_APP_URL !== 'https://clicko-studios-previa.vercel.app' ||
       process.env.RENDER_EXTERNAL_HOSTNAME !== 'clicko-studios.onrender.com')) {
    failures.push('YOUTUBE_TRIAL_CONFIGURATION_INVALID');
  }
  try {
    const dsn=process.env.AUTH_DATABASE_URL || '';
    identityConfig(dsn);
    const identity=new URL(dsn);
    const social=process.env.SOCIAL_DATABASE_URL;
    if(!identity.hostname || identity.pathname.length<2)failures.push('IDENTITY_DATABASE_REQUIRED');
    if(social && URL.canParse(social)){
      const other=new URL(social);
      if(identity.hostname.toLowerCase()===other.hostname.toLowerCase() &&
        (identity.port||'5432')===(other.port||'5432') &&
        decodeURIComponent(identity.pathname)===decodeURIComponent(other.pathname))
        failures.push('IDENTITY_DATABASE_SEPARATION_REQUIRED');
    }
  } catch { failures.push('AUTH_DATABASE_URL_INVALID'); }
  if(configured('AUTH_MIGRATION_DATABASE_URL')) failures.push('MIGRATION_ROLE_FORBIDDEN_IN_RUNTIME');
  if((process.env.AUTH_EMAIL_VERIFICATION_REQUIRED==='true'||process.env.AUTH_MAIL_VALIDATED==='true')&&!mailSettings())
    failures.push('AUTH_MAIL_NOT_VALIDATED');
  if (process.env.VERCEL === '1') failures.push('PERSISTENT_BACKEND_REQUIRED');
  if (process.env.CLICKO_DEV_AUTH_BYPASS === 'true' || process.env.AUTH_DEV_EXPOSE_TOKENS === 'true') failures.push('DEV_AUTH_FORBIDDEN');
  const publicUrlValue = process.env.PUBLIC_APP_URL?.trim();
  let publicUrl: URL | undefined;

  if (!publicUrlValue) failures.push('PUBLIC_APP_URL_REQUIRED');
  else {
    try {
      publicUrl = new URL(publicUrlValue);
      if (publicUrl.username || publicUrl.password || publicUrl.hostname === '[::1]') failures.push('PUBLIC_APP_URL_INVALID');
      if (publicUrl.protocol !== 'https:') failures.push('PUBLIC_APP_URL_HTTPS_REQUIRED');
      if (['localhost', '127.0.0.1', '::1'].includes(publicUrl.hostname)) failures.push('PUBLIC_APP_URL_PUBLIC_HOST_REQUIRED');
      if (publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash) failures.push('PUBLIC_APP_URL_ORIGIN_REQUIRED');
    } catch { failures.push('PUBLIC_APP_URL_INVALID'); }
  }

  if (process.env.SOCIAL_STORAGE_DRIVER !== 'postgres') failures.push('SOCIAL_STORAGE_DRIVER_POSTGRES_REQUIRED');
  if (!configured('SOCIAL_DATABASE_URL')) failures.push('SOCIAL_DATABASE_URL_REQUIRED');
  else {
    try {
      const db = new URL(process.env.SOCIAL_DATABASE_URL!);
      if (!['postgres:', 'postgresql:'].includes(db.protocol) || [...db.searchParams.keys()].some(key => /^(ssl|uselibpqcompat)/i.test(key)))
        failures.push('SOCIAL_DATABASE_TLS_OVERRIDE_FORBIDDEN');
    } catch { failures.push('SOCIAL_DATABASE_URL_INVALID'); }
  }
  if (!configured('SOCIAL_DATABASE_SSL') || process.env.SOCIAL_DATABASE_SSL === 'disable') failures.push('SOCIAL_DATABASE_SSL_REQUIRED');
  try {
    const cipher = createTokenCipherFromEnvironment();
    if (!cipher && providerVariables.some(([, id, secret, redirect]) => [id, secret, redirect].every(configured))) {
      failures.push('SOCIAL_TOKEN_ENCRYPTION_KEY_REQUIRED');
    }
  } catch { failures.push('SOCIAL_TOKEN_ENCRYPTION_KEY_INVALID'); }

  const callback = publicUrl ? new URL('/api/integrations/oauth/callback', publicUrl).toString() : '';
  for (const [provider, clientKey, secretKey, redirectKey] of providerVariables) {
    const present = [clientKey, secretKey, redirectKey].filter(configured);
    if (present.length > 0 && present.length < 3) failures.push(`${provider}_OAUTH_CONFIGURATION_INCOMPLETE`);
    if (present.length === 3 && process.env[redirectKey]?.trim() !== callback) failures.push(`${provider}_REDIRECT_URI_MISMATCH`);
  }

  const billingVariables = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_SOLO', 'STRIPE_PRICE_TEAM', 'STRIPE_PRICE_BUSINESS'];
  const billingConfigured = billingVariables.filter(configured);
  if (billingConfigured.length > 0 && billingConfigured.length < billingVariables.length) failures.push('STRIPE_BILLING_CONFIGURATION_INCOMPLETE');

  if (failures.length) throw new Error(`PRODUCTION_CONFIGURATION_INVALID:${failures.join(',')}`);
}

export function requestContext(req: Request, res: Response, next: NextFunction) {
  const candidate = String(req.header('x-request-id') || '');
  const requestId = /^[A-Za-z0-9._:-]{8,128}$/.test(candidate) ? candidate : randomUUID();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https:; media-src 'self' blob: https:; worker-src 'self' blob:");
  }
  next();
}
