// The owner's side of a live card: its key, what was last sent out, and what to do
// when two devices have edited the same card.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { staticLink } from "../card/codec.ts";
import { latest, liveCode, LiveError, newKey, publish, takeDown } from "../card/live.ts";
import type { Card } from "../card/types.ts";
import { read, write } from "./store.ts";

export type Owner = { key: string; live: string; rev: number; sent: string };
const good = (o: Owner | null): Owner | null => (o && typeof o.key === "string" && typeof o.live === "string" && typeof o.rev === "number" ? o : null);

export function useOwner(card: Card, setCard: (c: Card) => void) {
  const [owner, setState] = useState<Owner | null>(() => good(read<Owner | null>("holocard.owner", null)));
  const [clash, setClash] = useState(false);
  const cur = useRef({ owner, card });
  cur.current = { owner, card };
  const save = useCallback((o: Owner | null) => { cur.current.owner = o; setState(o); write("holocard.owner", o); }, []);
  const text = useMemo(() => staticLink(card), [card]);
  const dirty = !!owner && owner.sent !== text;

  const adopt = useCallback((key: string, live: string, c: Card, rev: number) => {
    const next = { ...c, live };
    cur.current.card = next;
    setCard(next); save({ key, live, rev, sent: staticLink(next) }); setClash(false);
  }, [save, setCard]);

  const send = useCallback(async (rev?: number): Promise<Card> => {
    const { owner: o, card: c } = cur.current;
    const key = o?.key ?? newKey(), live = o?.live ?? (await liveCode(key)), next = { ...c, live };
    try {
      const now = await publish(key, rev ?? o?.rev ?? 0, next);
      save({ key, live, rev: now, sent: staticLink(next) });
      setClash(false);
    } catch (e) {
      if (e instanceof LiveError && e.kind === "conflict") setClash(true);
      throw e;
    }
    if (!o) setCard({ ...cur.current.card, live });
    return next;
  }, [save, setCard]);

  // the card to hand out, with every edit so far already sent
  const ready = useCallback(async () => {
    const { owner: o, card: c } = cur.current;
    return o && o.sent === staticLink(c) ? { ...c, live: o.live } : send();
  }, [send]);

  const settle = useCallback(async (which: "theirs" | "mine") => {
    const o = cur.current.owner!, new_ = await latest(o.live);
    if (!new_) return;
    if (which === "theirs") adopt(o.key, o.live, new_.card, new_.rev); else await send(new_.rev);
  }, [adopt, send]);

  const drop = useCallback(() => { save(null); setClash(false); setCard({ ...cur.current.card, live: undefined }); }, [save, setCard]);
  const down = useCallback(async () => { await takeDown(cur.current.owner!.key); drop(); }, [drop]);

  // pick up edits made on the owner's other devices
  useEffect(() => {
    const look = async () => {
      const o = cur.current.owner;
      if (!o || document.visibilityState !== "visible") return;
      try {
        const l = await latest(o.live, o.rev);
        if (!l || cur.current.owner?.rev !== o.rev) return;
        if (staticLink(cur.current.card) === o.sent) adopt(o.key, o.live, l.card, l.rev); else setClash(true);
      } catch (e) {
        if (e instanceof LiveError && e.kind === "gone") drop();
      }
    };
    void look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [adopt, drop]);

  return { owner, dirty, clash, ready, send, settle, down, adopt };
}
export type Ownership = ReturnType<typeof useOwner>;
