import { publicOrigin } from './public-origins.mjs';
import { pathToFileURL } from 'node:url';

const expectedResponses = [
  ['/api/health', 200, body => body.status === 'ok'],
  ['/api/ready', 200, body => body.status === 'ready' && body.studios === 'ready' && !body.development],
  ['/api/governance/auth/session', 401],
  ['/api/integrations/connections', 401],
  ['/api/integrations/publications/scheduled', 401],
  ['/api/integrations/analytics/snapshots', 401],
];

// Checks only the externally visible boundary. It does not authenticate, enqueue or publish.
export async function checkSocialPilot(origin, request = fetch) {
  return Promise.all(expectedResponses.map(async ([route, expectedStatus, matches]) => {
    try {
      const response = await request(new URL(route, origin), {
        method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(15_000),
      });
      if (response.status !== expectedStatus) return { route, ok: false, status: response.status };
      const body = response.headers.get('content-type')?.includes('application/json')
        ? await response.json() : null;
      const ok = Boolean(body && typeof body === 'object' && !Array.isArray(body) && (!matches || matches(body)));
      return { route, ok, status: response.status };
    } catch {
      return { route, ok: false, status: null };
    }
  }));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const results = await checkSocialPilot(publicOrigin({ NODE_ENV: 'production', PUBLIC_APP_URL: process.argv[2] }));
    for (const item of results) console.log(`${item.ok ? 'OK' : 'FALHA'} ${item.route} ${item.status ?? 'sem resposta válida'}`);
    if (results.some(item => !item.ok)) process.exitCode = 1;
    else console.log('Fronteira aprovada. Ainda falta validar sessão, fila e provedores com uma conta de teste.');
  } catch {
    console.error('Uso: node scripts/check-social-pilot.mjs https://<origem-da-homologacao>');
    process.exitCode = 1;
  }
}
