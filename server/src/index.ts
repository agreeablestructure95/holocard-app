// Holds the latest version of each live card. It never sees a card's contents:
// `data` is encrypted in the owner's browser with a key that is only in the link.
// Whoever creates a card proves ownership later with a token kept here as a hash.
interface Statement { bind(...v: unknown[]): Statement; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }>; run(): Promise<{ meta: { changes: number } }> }
interface Env { DB: { prepare(sql: string): Statement }; WRITES: { limit(o: { key: string }): Promise<{ success: boolean }> } }
type Row = { id: string; owner: string; rev: number; at: number; data: string | null };

const TABLE = "CREATE TABLE IF NOT EXISTS cards (id TEXT PRIMARY KEY, owner TEXT NOT NULL, rev INTEGER NOT NULL, made INTEGER NOT NULL, at INTEGER NOT NULL, data TEXT) WITHOUT ROWID";
const INDEX = "CREATE INDEX IF NOT EXISTS cards_made ON cards (made)";
const MOST = 64_000; // characters of one encrypted card, photo included
const NEW_PER_DAY = 1000; // stops one visitor filling the free database
const CORS = {
  // Any site may call this: nothing here depends on cookies.
  "access-control-allow-origin": "*", "access-control-allow-methods": "GET,PUT,DELETE,POST",
  "access-control-allow-headers": "authorization,content-type", "access-control-max-age": "86400",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" } });
const fail = (status: number, error: string) => json({ error }, status);
const isId = (s: unknown): s is string => typeof s === "string" && /^[\w-]{22}$/.test(s);
const isRev = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;

async function ownerOf(req: Request): Promise<string | null> {
  const token = /^Bearer ([\w-]{43})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function body(req: Request): Promise<Record<string, unknown> | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MOST + 1000) return null;
  const text = await req.text();
  if (text.length > MOST + 1000) return null;
  try { const v = JSON.parse(text); return v && typeof v === "object" ? v : null; } catch { return null; }
}

async function handle(req: Request, env: Env): Promise<Response> {
  const path = new URL(req.url).pathname, id = /^\/v1\/cards\/([\w-]{22})$/.exec(path)?.[1];
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  // Which of these kept cards have changed? Up to 40 at a time, 8 per answer.
  if (path === "/v1/changes" && req.method === "POST") {
    const have = (await body(req))?.cards;
    if (!Array.isArray(have) || !have.length || have.length > 40 || !have.every((c) => Array.isArray(c) && isId(c[0]) && isRev(c[1]))) return fail(400, "bad request");
    const { results } = await env.DB.prepare(`SELECT id, rev, at, data FROM cards WHERE ${have.map(() => "(id = ? AND rev > ?)").join(" OR ")} LIMIT 8`).bind(...have.flat()).all<Row>();
    return json({ cards: results });
  }
  if (!id) return fail(404, "not found");

  if (req.method === "GET") {
    const row = await env.DB.prepare("SELECT rev, at, data FROM cards WHERE id = ?").bind(id).first<Row>();
    if (!row) return fail(404, "no such card");
    const have = Number(new URL(req.url).searchParams.get("have") ?? 0);
    return row.rev === have ? json({ rev: row.rev, at: row.at, same: true }) : json(row);
  }

  if (req.method !== "PUT" && req.method !== "DELETE") return fail(405, "method not allowed");
  if (!(await env.WRITES.limit({ key: req.headers.get("cf-connecting-ip") ?? "local" })).success) return fail(429, "too many changes, wait a minute");
  const owner = await ownerOf(req);
  if (!owner) return fail(401, "no owner token");
  const now = Date.now();

  if (req.method === "DELETE") {
    // the row stays, empty, so holders learn the card is gone and nobody can reuse its id
    const done = await env.DB.prepare("UPDATE cards SET data = NULL, rev = rev + 1, at = ? WHERE id = ? AND owner = ? AND data IS NOT NULL").bind(now, id, owner).run();
    return done.meta.changes ? json({ ok: true }) : fail(403, "not your card");
  }

  const sent = await body(req);
  if (!sent || !isRev(sent.rev) || typeof sent.data !== "string" || !/^[\w-]{40,}$/.test(sent.data) || sent.data.length > MOST) return fail(400, "bad card");
  if (sent.rev === 0) {
    // the daily limit is checked inside the insert: one trip to the database, and two cards at once can't both take the last place
    const made = await env.DB.prepare("INSERT INTO cards (id, owner, rev, made, at, data) SELECT ?, ?, 1, ?, ?, ? WHERE (SELECT count(*) FROM cards WHERE made > ?) < ? ON CONFLICT DO NOTHING").bind(id, owner, now, now, sent.data, now - 86_400_000, NEW_PER_DAY).run();
    if (made.meta.changes) return json({ rev: 1, at: now }, 201);
  } else {
    // only over the version the owner last saw, so two devices can't silently overwrite each other
    const done = await env.DB.prepare("UPDATE cards SET data = ?, rev = rev + 1, at = ? WHERE id = ? AND owner = ? AND rev = ? AND data IS NOT NULL").bind(sent.data, now, id, owner, sent.rev).run();
    if (done.meta.changes) return json({ rev: sent.rev + 1, at: now });
  }
  const row = await env.DB.prepare("SELECT owner, rev, data FROM cards WHERE id = ?").bind(id).first<Row>();
  if (!row) return sent.rev === 0 ? fail(503, "too many new cards today") : fail(404, "no such card");
  if (row.owner !== owner) return fail(403, "not your card");
  return row.data === null ? fail(410, "taken down") : json({ error: "changed elsewhere", rev: row.rev }, 409);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await handle(req.clone() as Request, env);
    } catch (e) {
      if (!/no such table/.test(String(e))) { console.error(e); return fail(500, "the server had a problem"); }
      // the very first request after a fresh deploy
      await env.DB.prepare(TABLE).run();
      await env.DB.prepare(INDEX).run();
      return handle(req, env);
    }
  },
};
