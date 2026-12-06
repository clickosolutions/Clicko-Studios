/** Read-only, loopback audit. Never emits response bodies, tokens, names or messages. */
const origin = new URL(process.argv[2] || "http://localhost:3000");
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) ||
  origin.protocol !== "http:"
)
  throw new Error("LOCAL_AUDIT_ONLY");
const paths = [
  "/api/health",
  "/api/ready",
  "/api/capabilities",
  "/api/governance/session",
  "/api/governance/clients",
  "/api/governance/users",
  "/api/governance/licenses",
  "/api/governance/usage",
  "/api/governance/approvals",
  "/api/governance/audit-logs",
  "/api/operations/projects",
  "/api/operations/inbox",
  "/api/operations/radar/monitors",
  "/api/operations/automations",
  "/api/operations/notifications",
  "/api/integrations/providers",
  "/api/integrations/connections",
  "/api/integrations/analytics/snapshots",
  "/api/integrations/publications/scheduled",
];
const results = [];
for (const path of paths) {
  const started = Date.now();
  try {
    const response = await fetch(new URL(path, origin), {
      signal: AbortSignal.timeout(15000),
      headers: { Accept: "application/json" },
    });
    const body = await response.json().catch(() => null);
    const counts = Object.fromEntries(
      Object.entries(body || {})
        .filter(([, value]) => Array.isArray(value))
        .map(([key, value]) => [key, value.length]),
    );
    const row = {
      path,
      status: response.status,
      json: body !== null,
      milliseconds: Date.now() - started,
      counts,
      ...(Array.isArray(body) ? { items: body.length } : {}),
      ...(typeof body?.code === "string" ? { code: body.code } : {}),
      ...(body?.storage ? { storage: body.storage } : {}),
      ...(typeof body?.workerEnabled === "boolean"
        ? { workerEnabled: body.workerEnabled }
        : {}),
    };
    if (path.endsWith("/providers"))
      row.providers = (Array.isArray(body) ? body : body?.providers || []).map(
        (provider) => ({
          id: provider.id,
          configured: provider.configured,
          available: provider.available,
          configurationStatus: provider.configurationStatus,
        }),
      );
    if (path.endsWith("/inbox"))
      row.inboxCapabilities = (body?.capabilities || []).map((provider) => ({
        provider: provider.provider,
        read: provider.read,
        reply: provider.reply,
        directMessages: provider.directMessages,
      }));
    results.push(row);
  } catch {
    results.push({
      path,
      status: 0,
      json: false,
      code: "LOCAL_REQUEST_FAILED",
      milliseconds: Date.now() - started,
    });
  }
}
console.log(
  JSON.stringify(
    {
      scope:
        "read-only loopback; no publishing, messages, billing, inference or media mutation",
      at: new Date().toISOString(),
      results,
    },
    null,
    2,
  ),
);
