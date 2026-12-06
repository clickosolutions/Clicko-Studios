import express, { type ErrorRequestHandler, type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export function assertRuntimeEnvironment(directory: string, env = process.env) {
  if (path.basename(directory).toLowerCase() === 'dist' && env.NODE_ENV !== 'production')
    throw new Error('BUNDLED_SERVER_REQUIRES_PRODUCTION');
}

/** Only explicitly trusted addresses, never a hop count supplied by an arbitrary proxy. */
export function trustedProxySetting(value?: string): false | string[] {
  if (!value || value === 'false') return false;
  const entries = value.split(',').map(item => item.trim());
  if (!entries.length || entries.length > 16 || entries.some(item => !item || item === 'true' || /^\d+$/.test(item)
    || !/^(?:loopback|linklocal|uniquelocal|[a-fA-F0-9.:]+(?:\/\d{1,3})?)$/.test(item)))
    throw new Error('TRUST_PROXY_ADDRESSES_REQUIRED');
  return entries;
}

export function requireWriteOrigin(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const site = req.header('sec-fetch-site');
  if (site === 'cross-site' || site === 'same-site')
    return res.status(403).json({ code: 'ORIGIN_DENIED', error: 'Origem da solicitação não autorizada.' });
  const origin = req.header('origin');
  if (!origin) return next(); // Non-browser clients still need their own credential/signature.
  try {
    const parsed = new URL(origin);
    const expected = process.env.NODE_ENV === 'production'
      ? new URL(process.env.PUBLIC_APP_URL || '').origin
      : `${req.protocol}://${req.get('host')}`;
    if (!['http:', 'https:'].includes(parsed.protocol) || origin !== parsed.origin || origin !== expected)
      throw new Error('ORIGIN_DENIED');
  } catch {
    return res.status(403).json({ code: 'ORIGIN_DENIED', error: 'Origem da solicitação não autorizada.' });
  }
  next();
}

export function apiWriteBoundary(req: Request, res: Response, next: NextFunction) {
  // This is a signed, unauthenticated provider ingress, not an exemption by prefix.
  if (req.method === 'POST' && req.path === '/governance/billing/webhook') return next();
  return requireWriteOrigin(req, res, next);
}

export function themeBootstrapHash(filename: string): string {
  // Must match Vite's inline first-paint bootstrap exactly, including closing-tag escaping.
  const source = readFileSync(filename, 'utf8').replace(/<\/script/gi, '<\\/script');
  return `sha256-${createHash('sha256').update(source).digest('base64')}`;
}

/** Frontend and backend currently share dist; server bundles are NEVER public assets. */
export function frontendFiles(directory: string) {
  const router = express.Router();
  router.use((req, res, next) => {
    let requested: string;
    try { requested = decodeURIComponent(req.path); }
    catch { return res.status(400).json({ code: 'INVALID_PATH' }); }
    if (/^\/api(?:\/|$)/i.test(requested) || /(?:^|\/)\./.test(requested)
      || /\.(?:map|cjs|ts|tsx|py|sql|log)$/i.test(requested)
      || /^\/(?:server(?:\/|\.|$)|attachmentWorker(?:\.|\/|$))/i.test(requested))
      return res.status(404).json({ code: 'NOT_FOUND' });
    next();
  });
  router.use(express.static(directory, { dotfiles: 'deny', index: false, setHeaders(res, filename) {
    res.setHeader('Cache-Control', path.basename(filename) === 'index.html' ? 'no-cache' : 'public, max-age=3600');
  } }));
  router.get('*', (req, res) => {
    if (path.extname(req.path) || !req.accepts('html')) return res.status(404).json({ code: 'NOT_FOUND' });
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(directory, 'index.html'));
  });
  return router;
}

export const safeHttpError: ErrorRequestHandler = (failure, _req, res, _next) => {
  if (res.headersSent) { res.end(); return; }
  const status = failure?.type === 'entity.too.large' ? 413
    : failure?.type === 'entity.parse.failed' || failure instanceof URIError ? 400
      : failure?.type === 'encoding.unsupported' ? 415 : 500;
  const code = status === 413 ? 'REQUEST_TOO_LARGE' : status === 400 ? 'INVALID_REQUEST'
    : status === 415 ? 'UNSUPPORTED_ENCODING' : 'INTERNAL_ERROR';
  // Do not log attacker-controlled bodies, URLs, query strings, headers or exceptions.
  console.warn('CLICKO_HTTP_FAILURE', { requestId: res.locals.requestId, code, status });
  res.status(status).setHeader('Cache-Control', 'no-store');
  res.json({ code, error: status < 500 ? 'Solicitação inválida ou acima do limite permitido.' : 'Não foi possível concluir esta operação.' });
};
