// Live cards against the real server code, on SQLite in place of Cloudflare's D1.
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { codeOf, ownerLink, qrLink, readLink, readLive, readOwner, shareLink } from "../src/card/codec.ts";
import { changes, latest, liveCode, newKey, publish, takeDown } from "../src/card/live.ts";
import { qrMatrix } from "../src/card/qr.ts";
import { SAMPLE } from "../src/card/types.ts";
import server from "../server/src/index.ts";

let db: DatabaseSync, down = false, busy = false, sent: string[] = [];
const prepare = (sql: string) => {
  let args: SQLInputValue[] = [];
  const s = {
    bind(...v: unknown[]) { args = v as SQLInputValue[]; return s; },
    async first() { return db.prepare(sql).get(...args) ?? null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; },
  };
  return s;
};
const env = { DB: { prepare }, WRITES: { limit: async () => ({ success: !busy }) } } as unknown as Parameters<typeof server.fetch>[1];
beforeEach(() => {
  db = new DatabaseSync(":memory:"); down = busy = false; sent = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (down) throw new TypeError("offline");
    sent.push(`${url} ${JSON.stringify(init.headers ?? "")} ${init.body ?? ""}`);
    return server.fetch(new Request(url, init), env);
  });
});
const photo = `data:image/jpeg;base64,${"/9j/4AAQ".repeat(4000)}`;

describe("live cards", () => {
  it("one link always shows the owner's latest version", async () => {
    const key = newKey(), live = await liveCode(key);
    expect(await publish(key, 0, { ...SAMPLE, photo })).toBe(1);
    const first = await latest(live);
    expect(first!.card).toEqual({ ...SAMPLE, photo, live });
    expect(await latest(live, 1)).toBeNull();
    expect(await publish(key, 1, { ...SAMPLE, phone: "+91 90000 11111" })).toBe(2);
    const second = (await latest(live, 1))!;
    expect(second.card.phone).toBe("+91 90000 11111");
    expect(qrLink(second.card)).toBe(qrLink(first!.card));
  });
  it("only the owner can change or remove it", async () => {
    const key = newKey(), live = await liveCode(key);
    await publish(key, 0, SAMPLE);
    const { id } = db.prepare("SELECT id FROM cards").get() as { id: string };
    const put = (token: string, rev: number) => server.fetch(new Request(`https://live.test/v1/cards/${id}`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ rev, data: "A".repeat(80) }) }), env);
    for (const rev of [0, 1, 2]) expect((await put("x".repeat(43), rev)).status).toBe(403);
    expect((await put("", 1)).status).toBe(401);
    expect((await server.fetch(new Request(`https://live.test/v1/cards/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${"x".repeat(43)}` } }), env)).status).toBe(403);
    expect((await latest(live))!.rev).toBe(1);
  });
  it("the server never sees the details, the link secret or the owner's key", async () => {
    const key = newKey(), live = await liveCode(key);
    await publish(key, 0, SAMPLE);
    await latest(live);
    const all = sent.join("\n") + JSON.stringify(db.prepare("SELECT * FROM cards").all());
    for (const secret of [key, live, "Mira", "longspan", "98450"]) expect(all).not.toContain(secret);
    const token = /Bearer ([\w-]+)/.exec(all)![1];
    expect(JSON.stringify(db.prepare("SELECT * FROM cards").all())).not.toContain(token);
  });
  it("two devices can't silently overwrite each other", async () => {
    const key = newKey();
    await publish(key, 0, SAMPLE);
    await publish(key, 1, { ...SAMPLE, role: "Partner" });
    await expect(publish(key, 1, { ...SAMPLE, role: "Director" })).rejects.toMatchObject({ kind: "conflict" });
    await expect(publish(key, 0, SAMPLE)).rejects.toMatchObject({ kind: "conflict" });
  });
  it("a card taken down stays down", async () => {
    const key = newKey(), live = await liveCode(key);
    await publish(key, 0, SAMPLE);
    await takeDown(key);
    await expect(latest(live)).rejects.toMatchObject({ kind: "gone" });
    await expect(publish(key, 0, SAMPLE)).rejects.toMatchObject({ kind: "gone" });
    expect(await changes([{ live, rev: 1 }])).toEqual([{ live, rev: 2, card: null }]);
  });
  it("kept cards catch up together, however many there are", async () => {
    const keys = Array.from({ length: 45 }, newKey), have = [];
    for (const [i, k] of keys.entries()) { await publish(k, 0, { ...SAMPLE, name: `Person ${i}` }); have.push({ live: await liveCode(k), rev: 1 }); }
    expect(await changes(have)).toEqual([]);
    for (const k of keys.slice(10, 31)) await publish(k, 1, { ...SAMPLE, name: "Changed" });
    const got = await changes(have);
    expect(got.map((c) => c.live).sort()).toEqual(have.slice(10, 31).map((h) => h.live).sort());
    expect(got.every((c) => c.card?.name === "Changed" && c.rev === 2)).toBe(true);
  });
  it("says what went wrong", async () => {
    const live = await liveCode(newKey());
    await expect(latest(live)).rejects.toMatchObject({ kind: "missing" });
    busy = true;
    await expect(publish(newKey(), 0, SAMPLE)).rejects.toThrow(/Wait a minute/);
    down = true;
    await expect(latest(live)).rejects.toMatchObject({ kind: "offline" });
  });
  it("the server refuses malformed requests", async () => {
    const go = (path: string, method: string, b?: string) => server.fetch(new Request(`https://live.test/v1/${path}`, { method, body: b, headers: { authorization: `Bearer ${"x".repeat(43)}` } }), env).then((r) => r.status);
    const id = "a".repeat(22);
    for (const b of ["", "null", "[]", "{", '{"rev":-1,"data":"x"}', '{"rev":0,"data":"<b>"}', JSON.stringify({ rev: 0, data: "A".repeat(64_001) }), "A".repeat(70_000)]) expect(await go(`cards/${id}`, "PUT", b)).toBe(400);
    for (const b of ["{}", '{"cards":[]}', '{"cards":[["x",1]]}', '{"cards":[["' + id + '","1"]]}', JSON.stringify({ cards: Array(41).fill([id, 0]) })]) expect(await go("changes", "POST", b)).toBe(400);
    expect(await go("cards/short", "GET")).toBe(404);
    expect(await go(`cards/${id}`, "POST", "{}")).toBe(405);
  });
  it("stops at the daily limit for new cards, and still saves the ones that exist", async () => {
    const key = newKey(); expect(await publish(key, 0, SAMPLE)).toBe(1);
    const add = db.prepare("INSERT INTO cards VALUES (?, 'x', 1, ?, 1, 'x')");
    for (let i = 0; i < 998; i++) add.run(`fill${i}`, Date.now());
    expect(await publish(newKey(), 0, SAMPLE)).toBe(1);
    const late = newKey(); await expect(publish(late, 0, SAMPLE)).rejects.toThrow();
    expect(db.prepare("SELECT count(*) AS n FROM cards").get()).toEqual({ n: 1000 });
    expect(await publish(key, 1, SAMPLE)).toBe(2);
    db.exec("UPDATE cards SET made = 0"); expect(await publish(late, 0, SAMPLE)).toBe(1);
  });
  it("links are told apart, and the code is smaller", async () => {
    const key = newKey(), live = await liveCode(key), card = { ...SAMPLE, live };
    expect(readLive(qrLink(card))).toBe(live);
    expect(shareLink(card)).toBe(qrLink(card));
    expect(readLink(qrLink(card))).toBeNull();
    expect(readLive(qrLink(SAMPLE))).toBeNull();
    expect(readOwner(ownerLink(key))).toBe(key);
    expect(readLive(ownerLink(key))).toBeNull();
    expect(readLive(`https://evil.example/#${live}`)).toBeNull();
    expect(codeOf(card)).toHaveLength(42);
    console.log(`QR: live ${qrMatrix(card).size}, fixed ${qrMatrix(SAMPLE).size}`);
    expect(qrMatrix(card).size).toBeLessThan(qrMatrix(SAMPLE).size);
  });
});
