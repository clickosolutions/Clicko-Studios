import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { createTokenCipherFromEnvironment } from './integrations/crypto';
import { trustedProxySetting } from './security/http';

const providerVariables = [
  ['META', 'META_APP_ID', 'META_APP_SECRET', 'META_REDIRECT_URI'],
  ['GOOGLE', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'],
  ['TIKTOK', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI'],
  ['LINKEDIN', 'LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'LINKEDIN_REDIRECT_URI'],
  ['PINTEREST', 'PINTEREST_APP_ID', 'PINTEREST_APP_SECRET', 'PINTEREST_REDIRECT_URI'],
  ['THREADS', 'THREADS_APP_ID', 'THREADS_APP_SECRET', 'THREADS_REDIRECT_URI'],
  ['X', 'X_CLIENT_ID', 'X_CLIENT_SECRET', 'X_REDIRECT_URI'],
] as const;

const configured = (key: string) => Boolean(process.env[key]?.trim());

export function validateProductionEnvironment() {
  if (process.env.NODE_ENV === 'production' && process.env.CLICKO_DEV_MODE === 'true') throw new Error('DEV_FORBIDDEN_IN_PRODUCTION');
  if (process.env.NODE_ENV === 'production' && process.env.CLICKO_LOCAL_OWNER_MODE === 'true') throw new Error('LOCAL_OWNER_FORBIDDEN_IN_PRODUCTION');
  if (process.env.NODE_ENV !== 'production') return;

  const failures: string[] = [];
  if ((process.env.CLICKO_RATE_LIMIT_SECRET || '').length < 32) failures.push('RATE_LIMIT_SECRET_REQUIRED');
  if (process.env.AUTH_DEV_EXPOSE_TOKENS === 'true') failures.push('AUTH_TOKEN_EXPOSURE_FORBIDDEN_IN_PRODUCTION');
  try { trustedProxySetting(process.env.CLICKO_TRUST_PROXY); } catch { failures.push('TRUST_PROXY_ADDRESSES_REQUIRED'); }
  if (process.env.CLICKO_DEV_AUTH_BYPASS === 'true') failures.push('DEV_AUTH_BYPASS_FORBIDDEN_IN_PRODUCTION');
  // Governance (credentials, sessions and workspace permissions) still uses an
  // atomic JSON snapshot. /tmp is ephemeral, not a durable serverless store.
  // Do not silently publish an app that loses identity or tokens on cold starts.
  if (process.env.VERCEL === '1') failures.push('VERCEL_DURABLE_GOVERNANCE_NOT_IMPLEMENTED');
  // These synchronous stores are NOT safe in a horizontally scaled deployment.
  // Explicit durable volume + one process is a transitional requirement, not a PG migration.
  if (process.env.CLICKO_DEPLOYMENT_MODE !== 'single-instance-durable') failures.push('SINGLE_INSTANCE_DURABLE_MODE_REQUIRED');
  if (process.env.WEB_CONCURRENCY && process.env.WEB_CONCURRENCY !== '1' || process.env.NODE_APP_INSTANCE && process.env.NODE_APP_INSTANCE !== '0') failures.push('MULTIPLE_GOVERNANCE_PROCESSES_FORBIDDEN');
  const persistentRoot = process.env.CLICKO_PERSISTENT_DATA_DIR;
  if (!persistentRoot || !path.isAbsolute(persistentRoot) || path.resolve(persistentRoot) === path.parse(path.resolve(persistentRoot)).root) failures.push('PRIVATE_PERSISTENT_VOLUME_REQUIRED');
  else {
    for (const publicRoot of ['public', 'dist']) {
      const relative = path.relative(path.resolve(publicRoot), path.resolve(persistentRoot));
      if (!relative || relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) failures.push('PRIVATE_PERSISTENT_VOLUME_REQUIRED');
    }
    for (const key of ['CLICKO_GOVERNANCE_DATA_FILE', 'CLICKO_KLIC_DATA_FILE', 'CLICKO_CONVERSATIONS_DIR']) {
      const value = process.env[key];
      const relative = value ? path.relative(path.resolve(persistentRoot), path.resolve(value)) : '..';
      if (!value || !path.isAbsolute(value) || !relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) failures.push(`${key}_PERSISTENT_PATH_REQUIRED`);
    }
  }
  const publicUrlValue = process.env.PUBLIC_APP_URL?.trim();
  let publicUrl: URL | undefined;

  if (!publicUrlValue) failures.push('PUBLIC_APP_URL_REQUIRED');
  else {
    try {
      publicUrl = new URL(publicUrlValue);
      if (publicUrl.protocol !== 'https:') failures.push('PUBLIC_APP_URL_HTTPS_REQUIRED');
      if (publicUrl.username || publicUrl.password) failures.push('PUBLIC_APP_URL_CREDENTIALS_FORBIDDEN');
      if (['localhost', '127.0.0.1', '::1'].includes(publicUrl.hostname)) failures.push('PUBLIC_APP_URL_PUBLIC_HOST_REQUIRED');
      if (publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash) failures.push('PUBLIC_APP_URL_ORIGIN_REQUIRED');
    } catch { failures.push('PUBLIC_APP_URL_INVALID'); }
  }

  if (process.env.SOCIAL_STORAGE_DRIVER !== 'postgres') failures.push('SOCIAL_STORAGE_DRIVER_POSTGRES_REQUIRED');
  if (!configured('SOCIAL_DATABASE_URL')) failures.push('SOCIAL_DATABASE_URL_REQUIRED');
  if (!configured('SOCIAL_DATABASE_SSL') || process.env.SOCIAL_DATABASE_SSL === 'disable') failures.push('SOCIAL_DATABASE_SSL_REQUIRED');
  try { createTokenCipherFromEnvironment(); } catch { failures.push('SOCIAL_TOKEN_ENCRYPTION_KEY_INVALID'); }

  const callback = publicUrl ? new URL('/api/integrations/oauth/callback', publicUrl).toString() : '';
  for (const [provider, clientKey, secretKey, redirectKey] of providerVariables) {
    const present = [clientKey, secretKey, redirectKey].filter(configured);
    // A default callback alone does not mean an unconfigured app was enabled.
    if ((configured(clientKey) || configured(secretKey)) && present.length < 3) failures.push(`${provider}_OAUTH_CONFIGURATION_INCOMPLETE`);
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
    const hash = res.app.locals.themeBootstrapHash;
    res.setHeader('Content-Security-Policy', `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'${hash ? ` '${hash}'` : ''}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https:; media-src 'self' blob: https:; worker-src 'self' blob:`);
    if (!_req.secure && !['/api/health','/api/ready'].includes(_req.path)) {
      res.setHeader('Cache-Control','no-store');
      return void res.status(426).json({code:'HTTPS_REQUIRED',error:'Utilize o endereço HTTPS oficial da Clicko.'});
    }
  }
  next();
}

/** Low-cardinality JSON logs, no path/query, credentials, IP, prompt or body. */
export function requestTelemetry(req:Request,res:Response,next:NextFunction) {
  const started=performance.now();
  const category=req.path.startsWith('/api/governance/auth/')?'auth':req.path.startsWith('/api/integrations/')?'social':req.path.startsWith('/api/klic/')?'klic':req.path.startsWith('/api/operations/')?'operations':req.path.startsWith('/api/v1/')?'media':req.path.startsWith('/api/')?'api':'frontend';
  res.once('finish',()=>{
    if(process.env.NODE_ENV==='production')console.info(JSON.stringify({event:'http.completed',requestId:res.locals.requestId,method:req.method,category,status:res.statusCode,durationMs:Math.round(performance.now()-started)}));
  });next();
}
