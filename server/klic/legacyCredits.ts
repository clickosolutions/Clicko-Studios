import type { Request, Response } from 'express';
import { consumeGovernanceUsage, type AuthContext } from '../governance';

/**
 * Legacy generation routes spend one KLIC credit from the plan, like the KLIC
 * conversation. Call it after request validation and immediately before the
 * provider call, so rejected or unconfigured requests are not charged. As in the
 * conversation, the credit is not returned when the provider fails.
 * Returns false after sending the refusal.
 */
export function debitLegacyKlicCredit(req: Request, res: Response) {
  const auth = (req as Request & { auth?: AuthContext }).auth;
  try {
    if (!auth) throw Object.assign(new Error('Sua sessão expirou. Entre novamente para continuar.'), { status: 401, code: 'AUTH_REQUIRED' });
    consumeGovernanceUsage(auth, 'klic_credits', 1);
    return true;
  } catch (error) {
    const failure = error as Error & { status?: number; code?: string };
    res.status(failure.status || 409).json({ error: failure.message, code: failure.code || 'KLIC_USAGE_DENIED', requestId: res.locals.requestId });
    return false;
  }
}
