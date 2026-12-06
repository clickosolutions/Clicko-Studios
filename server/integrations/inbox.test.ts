import test from "node:test";
import assert from "node:assert/strict";
import { inboxCapability, readYouTubeInbox } from "./inbox";
import { emptyCapabilities, type StoredSocialConnection } from "./types";

const connection = {
  id: "fixture-connection",
  provider: "youtube",
  providerAccountId: "fixture-channel",
  ownerId: "w",
  ownerType: "workspace",
  actorId: "owner",
  displayName: "Fixture channel",
  status: "connected",
  scopes: ["https://www.googleapis.com/auth/youtube.force-ssl"],
  capabilities: emptyCapabilities(),
  accessTokenEncrypted: "not-used",
  createdAt: "2026-12-03",
  updatedAt: "2026-12-03",
} as StoredSocialConnection;
test("only the implemented, authorized transport advertises inbox reads; no replies or DMs are invented", () => {
  assert.equal(inboxCapability(connection, true).read, true);
  assert.equal(inboxCapability(connection, true).reply, false);
  assert.equal(inboxCapability(connection, true).directMessages, false);
  assert.equal(inboxCapability(connection, false).read, false);
  assert.equal(
    inboxCapability({ ...connection, scopes: [] }, true).read,
    false,
  );
  assert.equal(
    inboxCapability({ ...connection, scopes: ["https://www.googleapis.com/auth/youtube.readonly"] }, true).read,
    false,
  );
  for (const provider of [
    "instagram",
    "facebook",
    "tiktok",
    "linkedin",
    "threads",
    "pinterest",
    "x",
  ] as const)
    assert.equal(
      inboxCapability({ ...connection, provider }, true).read,
      false,
    );
});
test("YouTube comments use the fixed official host, page token and authorization header; data remains plain text", async () => {
  const fetcher = (async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://www.googleapis.com");
    assert.equal(
      url.searchParams.get("allThreadsRelatedToChannelId"),
      "fixture-channel",
    );
    assert.equal(url.searchParams.get("pageToken"), "fixture-next");
    assert.equal(
      new Headers(init?.headers).get("authorization"),
      "Bearer fixture-token",
    );
    return new Response(
      JSON.stringify({
        nextPageToken: "next2",
        items: [
          {
            id: "thread",
            snippet: {
              videoId: "vid",
              topLevelComment: {
                id: "comment",
                snippet: {
                  authorDisplayName: "Fixture explicit",
                  textOriginal: "<script>Not executable</script>",
                  publishedAt: "2026-12-03T12:00:00Z",
                },
              },
            },
          },
        ],
      }),
    );
  }) as typeof fetch;
  const result = await readYouTubeInbox(
    {
      credentials: {
        clientId: "fixture",
        clientSecret: "fixture",
        redirectUri: "http://localhost/callback",
      },
      fetch: fetcher,
      signal: AbortSignal.timeout(1000),
    },
    { accessToken: "fixture-token", scopes: connection.scopes },
    connection,
    "fixture-next",
  );
  assert.equal(result.observations.length, 1);
  assert.equal(
    result.observations[0].messages[0].body,
    "<script>Not executable</script>",
  );
  assert.equal(result.nextCursor, "next2");
  assert.equal(result.partial, true);
  assert.doesNotMatch(JSON.stringify(result), /fixture-token|clientSecret/);
});
test("invalid inbox pagination cannot redirect a credential-bearing request", async () => {
  let called = false;
  await assert.rejects(
    () =>
      readYouTubeInbox(
        {
          credentials: {
            clientId: "x",
            clientSecret: "x",
            redirectUri: "http://localhost/cb",
          },
          fetch: (async () => {
            called = true;
            throw new Error();
          }) as typeof fetch,
          signal: AbortSignal.timeout(1000),
        },
        { accessToken: "x", scopes: connection.scopes },
        connection,
        "https://foreign.test/steal",
      ),
    { code: "SOCIAL_CURSOR_INVALID" },
  );
  assert.equal(called, false);
});

test("a channel-readonly grant is rejected before contacting the comments API", async () => {
  let called = false;
  const readonly = { ...connection, scopes: ["https://www.googleapis.com/auth/youtube.readonly"] };
  await assert.rejects(
    () => readYouTubeInbox({
      credentials: { clientId: "fixture", clientSecret: "fixture", redirectUri: "http://localhost/cb" },
      fetch: (async () => { called = true; throw new Error("UNEXPECTED_PROVIDER_CALL"); }) as typeof fetch,
      signal: AbortSignal.timeout(1000),
    }, { accessToken: "not-used", scopes: readonly.scopes }, readonly),
    { code: "SOCIAL_INBOX_UNAVAILABLE" },
  );
  assert.equal(called, false);
});
