// Live cards: the link stays the same and the owner can change what it shows.
//
//   owner key (32 random bytes, stays with the owner)
//     └─ link secret (16 bytes, in the QR code)  ->  card id + encryption key
//     └─ write token (32 bytes, sent only to save a change)
//
// Each arrow is one-way HKDF. Holding a link lets you read a card, not change it,
// and the server, which has neither key nor secret, can do neither.
import { strFromU8, strToU8 } from "fflate";
import { b64url, fromDigits, readLink, staticLink, toDigits, unb64url } from "./codec.ts";
import type { Card } from "./types.ts";

export const SERVER: string = (import.meta.env.VITE_LIVE_SERVER ?? "").replace(/\/$/, "");
export const hasServer = SERVER !== "";
const LIVE = 2; // the first byte of a live code, where a self-contained card has 1

export class LiveError extends Error {
  constructor(public kind: "offline" | "missing" | "gone" | "conflict" | "refused", message: string) { super(message); }
}

async function derive(from: Uint8Array, use: string, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", from as BufferSource, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: strToU8(`holocard ${use}`) as BufferSource }, key, bytes * 8));
}

export const newKey = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
export async function liveCode(key: string): Promise<string> {
  const code = new Uint8Array(17);
  code[0] = LIVE;
  code.set(await derive(unb64url(key), "link", 16), 1);
  return toDigits(code);
}

const readers = new Map<string, Promise<{ id: string; aes: CryptoKey }>>();
function reader(live: string) {
  let r = readers.get(live);
  if (!r) {
    r = (async () => {
      const secret = fromDigits(live)!.subarray(1);
      const aes = await crypto.subtle.importKey("raw", (await derive(secret, "read", 32)) as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
      return { id: b64url(await derive(secret, "id", 16)), aes };
    })();
    readers.set(live, r);
  }
  return r;
}

export async function seal(live: string, card: Card): Promise<string> {
  const { id, aes } = await reader(live), iv = crypto.getRandomValues(new Uint8Array(12));
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: strToU8(id) as BufferSource }, aes, strToU8(staticLink(card)) as BufferSource));
  const out = new Uint8Array(12 + box.length);
  out.set(iv); out.set(box, 12);
  return b64url(out);
}
export async function unseal(live: string, data: string): Promise<Card> {
  const { id, aes } = await reader(live), b = unb64url(data);
  let card: Card | null = null;
  try { card = readLink(strFromU8(new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(0, 12), additionalData: strToU8(id) as BufferSource }, aes, b.slice(12))))); } catch { /* not ours */ }
  if (!card) throw new LiveError("refused", "This card could not be read.");
  return { ...card, live };
}

type Answer = { rev: number; at: number; data?: string | null; same?: boolean };
async function call(path: string, init: RequestInit = {}): Promise<Answer & { cards?: (Answer & { id: string })[] }> {
  let res: Response;
  try { res = await fetch(`${SERVER}/v1/${path}`, { ...init, signal: AbortSignal.timeout(12000), headers: init.body ? { "content-type": "application/json", ...init.headers } : init.headers }); } catch { throw new LiveError("offline", "Can't reach the card server. Check your connection and try again."); }
  if (res.ok) return res.json();
  if (res.status === 404) throw new LiveError("missing", "There is no card at this link.");
  if (res.status === 409) throw new LiveError("conflict", "This card was changed on another device.");
  if (res.status === 410) throw new LiveError("gone", "This card has been taken down.");
  if (res.status === 403 || res.status === 401) throw new LiveError("refused", "This device doesn't have the key to this card.");
  if (res.status === 429) throw new LiveError("refused", "Too many changes in a row. Wait a minute, then try again.");
  throw new LiveError("offline", "The card server isn't answering. Try again later.");
}

export type Latest = { card: Card; rev: number; at: number };
// null means nothing newer than `have`
export async function latest(live: string, have = 0): Promise<Latest | null> {
  const a = await call(`cards/${(await reader(live)).id}?have=${have}`);
  if (a.data === null) throw new LiveError("gone", "This card has been taken down.");
  if (a.same || !a.data || a.rev <= have) return null;
  return { card: await unseal(live, a.data), rev: a.rev, at: a.at };
}

const auth = async (key: string) => ({ authorization: `Bearer ${b64url(await derive(unb64url(key), "write", 32))}` });
export async function publish(key: string, rev: number, card: Card): Promise<number> {
  const live = await liveCode(key), { id } = await reader(live);
  return (await call(`cards/${id}`, { method: "PUT", headers: await auth(key), body: JSON.stringify({ rev, data: await seal(live, card) }) })).rev;
}
export async function takeDown(key: string) {
  await call(`cards/${(await reader(await liveCode(key))).id}`, { method: "DELETE", headers: await auth(key) });
}

export type Change = { live: string; rev: number; card: Card | null }; // null: taken down
export async function changes(have: { live: string; rev: number }[]): Promise<Change[]> {
  const out: Change[] = [];
  for (let i = 0; i < have.length; i += 40) {
    const by = new Map(await Promise.all(have.slice(i, i + 40).map(async (h): Promise<[string, { live: string; rev: number }]> => [(await reader(h.live)).id, { ...h }])));
    for (let more = true; more; ) {
      const { cards = [] } = await call("changes", { method: "POST", body: JSON.stringify({ cards: [...by].map(([id, h]) => [id, h.rev]) }) });
      more = cards.length === 8;
      for (const c of cards) {
        const h = by.get(c.id);
        if (!h || c.rev <= h.rev) { more = false; continue; }
        h.rev = c.rev;
        try { out.push({ live: h.live, rev: c.rev, card: c.data ? await unseal(h.live, c.data) : null }); } catch { /* leave the copy we have */ }
      }
    }
  }
  return out;
}
