import type { Card, Field } from "./types.ts";

export type Action = { field: Field; label: string; text: string; href: string };

const handle = (v: string, site: RegExp) => v.trim().replace(/^https?:\/\//i, "").replace(site, "").replace(/^@/, "").replace(/[/?#].*$/, "");

// Cards come from strangers, so every link is rebuilt from its parts and can
// only ever be https, tel or mailto.
export function actions(card: Card): Action[] {
  const out: Action[] = [];
  const add = (field: Field, label: string, text: string, href: string | null) => { if (text && href) out.push({ field, label, text, href }); };
  const digits = card.phone.replace(/[^\d+]/g, "");
  add("phone", "Call", card.phone, digits.length > 4 ? `tel:${digits}` : null);
  add("email", "Email", card.email, /^[^\s@]+@[^\s@]+$/.test(card.email) ? `mailto:${encodeURIComponent(card.email).replace("%40", "@")}` : null);
  add("web", "Website", card.web.replace(/^https?:\/\//i, "").replace(/\/$/, ""), webUrl(card.web));
  const profile = (field: Field, label: string, site: RegExp, base: string) => {
    const h = handle(card[field], site);
    add(field, label, h, h ? base + encodeURIComponent(h) : null);
  };
  profile("linkedin", "LinkedIn", /^([a-z]+\.)?linkedin\.com\/in\//i, "https://www.linkedin.com/in/");
  profile("github", "GitHub", /^(www\.)?github\.com\//i, "https://github.com/");
  profile("x", "X", /^(www\.)?(x|twitter)\.com\//i, "https://x.com/");
  profile("instagram", "Instagram", /^(www\.)?instagram\.com\//i, "https://www.instagram.com/");
  return out;
}

export function webUrl(v: string): string | null {
  if (!v.trim()) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return /^https?:$/.test(u.protocol) && u.hostname.includes(".") && !u.username ? u.href : null;
  } catch {
    return null;
  }
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n");

// Lines over 75 bytes must be folded (RFC 6350); never inside a character.
function fold(line: string): string {
  const enc = new TextEncoder();
  let out = "", size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > 73) { out += "\r\n "; size = 1; }
    out += ch;
    size += n;
  }
  return out;
}

export function vcard(card: Card): string {
  const words = card.name.split(/\s+/), last = words.length > 1 ? words.pop()! : "";
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `N:${esc(last)};${esc(words.join(" "))};;;`, `FN:${esc(card.name)}`];
  if (card.org) lines.push(`ORG:${esc(card.org)}`);
  if (card.role) lines.push(`TITLE:${esc(card.role)}`);
  for (const a of actions(card)) {
    if (a.field === "phone") lines.push(`TEL;TYPE=CELL:${a.href.slice(4)}`);
    else if (a.field === "email") lines.push(`EMAIL:${esc(card.email)}`);
    else lines.push(`URL${a.field === "web" ? "" : `;TYPE=${a.label}`}:${a.href}`);
  }
  if (card.note) lines.push(`NOTE:${esc(card.note)}`);
  const m = card.photo && /^data:image\/(jpeg);base64,(.+)$/.exec(card.photo);
  if (m) lines.push(`PHOTO;ENCODING=b;TYPE=JPEG:${m[2]}`);
  lines.push("END:VCARD");
  return lines.map(fold).join("\r\n") + "\r\n";
}
