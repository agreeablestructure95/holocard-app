import { clean, qrLink } from "../card/codec.ts";
import { EMPTY, type Card } from "../card/types.ts";

// Everything stays on this device. Storage can be missing or full, so a
// failure only means the card is not remembered.
const read = <T,>(key: string, or: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? "") as T; } catch { return or; } };
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } };

export type Kept = { card: Card; at: number };
export const loadMine = (): Card => clean(read<Partial<Card>>("holocard.mine", EMPTY));
export const saveMine = (c: Card) => write("holocard.mine", c);
export const loadKept = (): Kept[] => {
  const list = read<unknown>("holocard.kept", []);
  return Array.isArray(list) ? list.filter((k) => k?.card?.name).map((k) => ({ card: clean(k.card), at: Number(k.at) || 0 })) : [];
};
const same = (a: Card, b: Card) => qrLink(a) === qrLink(b);
export function keep(list: Kept[], card: Card): Kept[] {
  const old = list.find((k) => same(k.card, card));
  const next = [{ card: { ...card, photo: card.photo ?? old?.card.photo }, at: Date.now() }, ...list.filter((k) => k !== old)].slice(0, 300);
  write("holocard.kept", next);
  return next;
}
export function forget(list: Kept[], card: Card): Kept[] {
  const next = list.filter((k) => !same(k.card, card));
  write("holocard.kept", next);
  return next;
}
