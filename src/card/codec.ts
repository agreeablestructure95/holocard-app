// A card travels inside its own link, so it needs no account and no database.
// (Live cards, in live.ts, put a short secret in the link instead.)
//
// The bytes are: version, style and tone, then the fields, deflated with a
// dictionary of phrases that business cards share. In a QR code they are
// written as decimal digits: QR has a numeric mode that packs three digits
// into ten bits, so digits cost under 1% extra where base64 would cost 33%.
// Fewer modules means the code scans, and tracks, from further away.
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import { EMPTY, FIELDS, LIMITS, STYLE_IDS, type Card } from "./types.ts";

export const BASE = "https://agreeablestructure95.github.io/holocard-app/";
const VERSION = 1;
// Changing this breaks every card already printed. Add a new version instead.
const DICTIONARY = strToU8(
  "Private Limited Technologies University Institute of Technology Vellore Bengaluru Mumbai Delhi Chennai Hyderabad London San Francisco New York " +
    "Product Manager Director Founder and CEO Consultant Designer Researcher Student Intern Data Scientist Machine Learning Senior Software Engineer Developer " +
    "Studio Labs Solutions Systems Global +44 +1 +91 .org .edu .ac.in .co.in .co .io .dev .in www. @outlook.com @yahoo.com @gmail.com .com",
);
const SEP = "\x1f";

export function clean(card: Partial<Card>): Card {
  const out = { ...EMPTY, ...card } as Card;
  for (const f of FIELDS) {
    // control characters would break the field separator and vCard lines
    out[f] = Array.from(String(out[f] ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ")).slice(0, LIMITS[f]).join("").trim();
  }
  if (!STYLE_IDS.includes(out.style)) out.style = "engraved";
  out.tone = Math.min(2, Math.max(0, Math.trunc(Number(out.tone) || 0)));
  if (out.photo && !/^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]{1,40000}$/.test(out.photo)) delete out.photo;
  if (out.live && !isLive(out.live)) delete out.live;
  return out;
}

// 42 digits: a version byte of 2, then the 16-byte secret
export const isLive = (s: string) => /^\d{42}$/.test(s) && fromDigits(s)?.[0] === 2;

export function pack(card: Card): Uint8Array {
  const c = clean(card);
  const text = FIELDS.map((f) => c[f]).join(SEP).replace(new RegExp(`${SEP}+$`), "");
  const body = deflateSync(strToU8(text), { level: 9, dictionary: DICTIONARY });
  const out = new Uint8Array(2 + body.length);
  out[0] = VERSION;
  out[1] = STYLE_IDS.indexOf(c.style) * 3 + c.tone;
  out.set(body, 2);
  return out;
}

export function unpack(bytes: Uint8Array): Card | null {
  try {
    if (bytes[0] !== VERSION || bytes.length > 2000) return null;
    // a fixed output size caps what a hostile link can expand to
    const room = new Uint8Array(4096);
    const values = strFromU8(inflateSync(bytes.subarray(2), { dictionary: DICTIONARY, out: room })).split(SEP);
    const card: Partial<Card> = { style: STYLE_IDS[Math.floor(bytes[1] / 3)], tone: bytes[1] % 3 };
    FIELDS.forEach((f, i) => { card[f] = values[i] ?? ""; });
    const out = clean(card);
    return out.name ? out : null;
  } catch {
    return null;
  }
}

// ----- bytes as digits: 12 bytes become 29 digits -------------------------
const DIGITS = Array.from({ length: 13 }, (_, n) => Math.ceil((n * 8) / Math.log2(10)));

export function toDigits(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 12) {
    const part = bytes.subarray(i, i + 12);
    let n = 0n;
    for (const b of part) n = (n << 8n) | BigInt(b);
    out += n.toString().padStart(DIGITS[part.length], "0");
  }
  return out;
}

export function fromDigits(s: string): Uint8Array | null {
  if (!/^\d+$/.test(s)) return null;
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 29) {
    const part = s.slice(i, i + 29), size = DIGITS.indexOf(part.length);
    if (size < 1) return null;
    let n = BigInt(part);
    if (n >> BigInt(size * 8)) return null;
    const bytes: number[] = [];
    for (let k = 0; k < size; k++) { bytes.unshift(Number(n & 255n)); n >>= 8n; }
    out.push(...bytes);
  }
  return Uint8Array.from(out);
}

export const b64url = (b: Uint8Array) => btoa(Array.from(b, (n) => String.fromCharCode(n)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// ----- links ----------------------------------------------------------------
export const codeOf = (card: Card) => card.live ?? toDigits(pack(card));
export const qrLink = (card: Card) => `${BASE}#${codeOf(card)}`;

// The link for messages can afford the photo.
export const shareLink = (card: Card) => (card.live ? qrLink(card) : staticLink(card));
export function staticLink(card: Card): string {
  const m = card.photo && /^data:image\/(webp|jpeg);base64,(.+)$/.exec(card.photo);
  const photo = m ? `.${m[1][0]}${m[2].replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}` : "";
  return `${BASE}#c${b64url(pack(card))}${photo}`;
}

function hashOf(link: string): string | null {
  const at = link.indexOf("#");
  if (at < 0) return null;
  const head = link.slice(0, at);
  if (head && !/\/holocard-app\/$/.test(head) && !/^(https?:\/\/)?localhost(:\d+)?\/$/.test(head)) return null;
  return link.slice(at + 1);
}

// the code of a live card, or null
export function readLive(link: string): string | null {
  const hash = hashOf(link);
  return hash && isLive(hash) ? hash : null;
}
// an owner's private link, for editing a card on another device
export const ownerLink = (key: string) => `${BASE}#edit-${key}`;
export const readOwner = (link: string) => /^edit-([\w-]{43})$/.exec(hashOf(link) ?? "")?.[1] ?? null;

export function readLink(link: string): Card | null {
  const hash = hashOf(link);
  if (hash === null) return null;
  try {
    if (/^\d+$/.test(hash)) {
      const b = fromDigits(hash);
      return b && unpack(b);
    }
    const m = /^c([\w-]+)(?:\.([wj])([\w-]+))?$/.exec(hash);
    if (!m) return null;
    const card = unpack(unb64url(m[1]));
    if (card && m[3]) {
      const data = m[3].replace(/-/g, "+").replace(/_/g, "/");
      card.photo = `data:image/${m[2] === "w" ? "webp" : "jpeg"};base64,${data}${"=".repeat((4 - (data.length % 4)) % 4)}`;
      return clean(card);
    }
    return card;
  } catch {
    return null;
  }
}
