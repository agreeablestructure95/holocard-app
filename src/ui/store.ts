import { clean, qrLink } from "../card/codec.ts";
import { changes, type Change } from "../card/live.ts";
import { EMPTY, FIELDS, type Card, type Field } from "../card/types.ts";

// Everything here stays on this device. Storage can be missing or full, so a
// failure only means the card is not remembered.
export const read = <T,>(key: string, or: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? "") as T; } catch { return or; } };
export const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } };

// rev, news and gone are for live cards: the version we hold, what changed since
// the card was last opened, and whether its owner has taken it down
export type Kept = { card: Card; at: number; rev?: number; news?: string[]; gone?: boolean };
export const loadMine = (): Card => clean(read<Partial<Card>>("holocard.mine", EMPTY));
export const saveMine = (c: Card) => write("holocard.mine", c);
export const loadKept = (): Kept[] => {
  const list = read<unknown>("holocard.kept", []);
  return Array.isArray(list) ? list.filter((k) => k?.card?.name).map((k) => ({
    card: clean(k.card), at: Number(k.at) || 0, rev: Number(k.rev) || 0, gone: !!k.gone, news: Array.isArray(k.news) ? k.news.map(String).slice(0, 14) : undefined,
  })) : [];
};
const save = (list: Kept[]) => { write("holocard.kept", list); return list; };
export const same = (a: Card, b: Card) => qrLink(a) === qrLink(b);
export function keep(list: Kept[], card: Card, rev = 0): Kept[] {
  const old = list.find((k) => same(k.card, card));
  return save([{ card: { ...card, photo: card.photo ?? (card.live ? undefined : old?.card.photo) }, at: Date.now(), rev }, ...list.filter((k) => k !== old)].slice(0, 300));
}
export const forget = (list: Kept[], card: Card) => save(list.filter((k) => !same(k.card, card)));

const NAMES: Record<Field, string> = {
  name: "name", role: "role", org: "company", phone: "phone number", email: "email", web: "website", linkedin: "LinkedIn", github: "GitHub", x: "X", instagram: "Instagram", note: "note",
};
export function differences(a: Card, b: Card): string[] {
  const out = FIELDS.filter((f) => a[f] !== b[f]).map((f) => NAMES[f]);
  if (a.photo !== b.photo) out.push("photo");
  if (!out.length && (a.style !== b.style || a.tone !== b.tone)) out.push("design");
  return out;
}
export function apply(list: Kept[], found: Change[], opened = false): Kept[] {
  if (!found.length) return list;
  return save(list.map((k) => {
    const c = found.find((f) => f.live === k.card.live);
    if (!c || c.rev < (k.rev ?? 0)) return k;
    if (!c.card) return { ...k, rev: c.rev, gone: true };
    return { ...k, card: c.card, rev: c.rev, gone: false, news: opened ? undefined : [...new Set([...(k.news ?? []), ...differences(k.card, c.card)])] };
  }));
}
export const refresh = (list: Kept[]) => changes(list.flatMap((k) => (k.card.live && !k.gone ? [{ live: k.card.live, rev: k.rev ?? 0 }] : [])));
