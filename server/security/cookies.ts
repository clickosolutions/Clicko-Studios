import type { Request } from 'express';

export function cookieValue(req: Request, name: string): string {
  const prefix = name + '=';
  const entry = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(prefix));
  return entry?.slice(prefix.length) ?? '';
}
