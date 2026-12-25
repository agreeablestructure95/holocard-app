import { App as Native } from "@capacitor/app";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { pack, qrLink, readLink, shareLink } from "../card/codec.ts";
import { actions, vcard, webUrl } from "../card/contact.ts";
import { flatten, fontsReady, paintBack, paintFront, preparePhoto } from "../card/paint.ts";
import { qrMatrix, type Matrix } from "../card/qr.ts";
import { STYLES } from "../card/styles.ts";
import { LIMITS, SAMPLE, SHELF, type Card, type Field } from "../card/types.ts";
import { isApp, open, saveFiles, shareUrl } from "./device.ts";
import { shrinkPhoto } from "./photo.ts";
import { forget, keep, loadKept, loadMine, saveMine, type Kept } from "./store.ts";

const Stage = lazy(() => import("../scene/Stage.tsx").then((m) => ({ default: m.Stage })));
const Scan = lazy(() => import("../ar/Scan.tsx").then((m) => ({ default: m.Scan })));

const TABS = [["#/", "Make", "make"], ["#/scan", "Scan", "scan"], ["#/cards", "Cards", "cards"]] as const;
const place = (at: View["at"]) => TABS.findIndex((t) => t[2] === at);

type View = { at: "make" } | { at: "scan" } | { at: "cards" } | { at: "card"; card: Card } | { at: "bad" };
function view(): View {
  const h = location.hash;
  if (h.length < 2 || h === "#/") return { at: "make" };
  if (h === "#/scan") return { at: "scan" };
  if (h === "#/cards") return { at: "cards" };
  const card = readLink(h);
  return card ? { at: "card", card } : { at: "bad" };
}
const slug = (c: Card) => c.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "card";
const png = (el: HTMLCanvasElement) => new Promise<Blob>((ok, no) => el.toBlob((b) => (b ? ok(b) : no(new Error("The picture could not be made."))), "image/png"));

export function App() {
  const [now, setNow] = useState<View>(view), [mine, setMine] = useState(loadMine), [kept, setKept] = useState<Kept[]>(loadKept), [toast, setToast] = useState("");
  const tab = useRef(0), way = useRef(0);
  const say = useCallback((m: string) => setToast(m), []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 4200); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    const on = () => { setNow(view()); scrollTo({ top: 0, behavior: "instant" }); };
    addEventListener("hashchange", on);
    if (isApp) {
      void Native.addListener("appUrlOpen", ({ url }) => { if (readLink(url)) location.hash = url.slice(url.indexOf("#") + 1); });
      void Native.addListener("backButton", () => {
        const box = document.querySelector<HTMLDialogElement>("dialog[open]"), was = location.hash;
        if (box) return box.close();
        if (view().at === "make") return void Native.exitApp();
        // a card opened from a link has nothing behind it, so go to the first page
        history.back();
        setTimeout(() => { if (location.hash === was) location.hash = "#/"; }, 150);
      });
    }
    return () => removeEventListener("hashchange", on);
  }, []);
  const store = useCallback((c: Card) => setKept((k) => keep(k, c)), []);
  const change = useCallback((c: Card) => { setMine(c); saveMine(c); }, []);
  const see = (c: Card) => { location.hash = shareLink(c).split("#")[1]; };

  // pages come in from the side their tab is on
  const here = place(now.at);
  if (here >= 0 && here !== tab.current) { way.current = Math.sign(here - tab.current); tab.current = here; }

  return (
    <div className={`app at-${now.at}`}>
      <header className="bar">
        <a className="brand" href="#/">HoloCard</a>
        <nav aria-label="Main" data-off={here < 0 || undefined} style={{ "--tab": tab.current } as React.CSSProperties}>
          {TABS.map(([href, label, at]) => (
            <a key={at} href={href} aria-current={now.at === at ? "page" : undefined}>{label}{at === "cards" && kept.length > 0 && <span className="count">{kept.length}</span>}</a>
          ))}
        </nav>
      </header>
      <main>
        <div className="page" key={now.at} style={{ "--way": way.current } as React.CSSProperties}>
        <Suspense fallback={<div className="stage" />}>
          {now.at === "make" && <Make card={mine} onChange={change} say={say} />}
          {now.at === "scan" && <Scan onCard={store} onSee={see} />}
          {now.at === "cards" && <Cards list={kept} onSee={see} onForget={(c) => setKept((k) => forget(k, c))} />}
          {now.at === "card" && <Show key={location.hash} card={now.card} kept={kept.some((k) => qrLink(k.card) === qrLink(now.card))} onKeep={() => { store(now.card); say("Saved to your cards on this device."); }} say={say} />}
          {now.at === "bad" && <section className="empty"><h1>This card link is damaged</h1><p>Part of it is missing. Ask for the link again, or scan the QR code.</p><a className="btn" href="#/scan">Scan a card</a></section>}
        </Suspense>
        </div>
      </main>
      <div className="toast" role="status" data-on={!!toast || undefined}>{toast}</div>
    </div>
  );
}

function Input({ card, field, label, hint, onChange, ...rest }: { card: Card; field: Field; label: string; hint?: string; onChange: (f: Field, v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange">) {
  return (
    <div className="field">
      <label>
        <span>{label}</span>
        <input {...rest} value={card[field]} maxLength={LIMITS[field]} placeholder={rest.placeholder ?? SAMPLE[field]} onChange={(e) => onChange(field, e.target.value)} aria-invalid={!!hint || undefined} aria-describedby={hint ? `${field}-hint` : undefined} />
      </label>
      {hint && <em id={`${field}-hint`}>{hint}</em>}
    </div>
  );
}

function Make({ card, onChange, say }: { card: Card; onChange: (c: Card) => void; say: (m: string) => void }) {
  const [flipped, setFlipped] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false), file = useRef<HTMLInputElement>(null), [code, setCode] = useState<Matrix | null>(null);
  const set = (f: Field, v: string) => onChange({ ...card, [f]: v });
  const named = !!card.name.trim();
  // until there is a name, a sample shows what each style does
  const shown = useMemo(() => (named ? card : { ...SAMPLE, style: card.style, tone: card.tone }), [card, named]);
  const style = STYLES[card.style];
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { say((e as Error).message || "That didn't work. Try again."); } finally { setBusy(false); } };
  const printFiles = async (sides: ("front" | "back")[]) => {
    await fontsReady();
    await preparePhoto(card);
    const files = [];
    for (const s of sides) files.push({ name: `${slug(card)}-${s}.png`, blob: await png(flatten(s === "front" ? paintFront(card) : paintBack(card), card)) });
    await saveFiles(files);
  };
  const extra = { autoCapitalize: "none", autoCorrect: "off", spellCheck: false } as const;

  return (
    <div className="make">
      <section className="view" aria-label="Your card">
        <Stage card={shown} flipped={flipped} onFlip={() => setFlipped((f) => !f)} onLink={named ? open : undefined} onError={setError} />
        <div className="pocket tooled">
          <button className="link" onClick={() => setFlipped(!flipped)}>{flipped ? "Show the front" : "Show the back"}</button>
          <p>{error || (named ? (flipped ? "Tap a line to open it." : "Drag to turn it. Tap to flip.") : "This is a sample. Add your name to start.")}</p>
        </div>
      </section>

      <form className="panel" onSubmit={(e) => e.preventDefault()}>
        <fieldset>
          <legend>Stock</legend>
          <div className="stocks" role="radiogroup" aria-label="Card stock">
            {SHELF.map((id) => (
              <button type="button" key={id} role="radio" aria-checked={card.style === id} className={`stock ${id}`} onClick={() => { onChange({ ...card, style: id, tone: id === card.style ? card.tone : 0 }); setFlipped(false); }}>
                <i style={{ background: STYLES[id].tones[card.style === id ? card.tone : 0].stock, borderColor: STYLES[id].tones[card.style === id ? card.tone : 0].edge }}>Aa</i>
                <b>{STYLES[id].name}</b>
              </button>
            ))}
          </div>
          <div className="tones" role="radiogroup" aria-label={`${style.name} colour`}>
            {style.tones.map((t, i) => <button type="button" key={t.name} role="radio" aria-checked={card.tone === i} onClick={() => onChange({ ...card, tone: i })}><i style={{ background: t.swatch }} />{t.name}</button>)}
          </div>
          <p className="about">{style.about}.</p>
        </fieldset>

        <fieldset>
          <legend>Front</legend>
          <Input card={card} field="name" label="Name" onChange={set} autoComplete="name" />
          <div className="pair">
            <Input card={card} field="role" label="Role" onChange={set} autoComplete="organization-title" />
            <Input card={card} field="org" label="Company or college" onChange={set} autoComplete="organization" />
          </div>
          <div className="photo">
            {card.photo && <img src={card.photo} alt="" />}
            <button type="button" className="btn quiet" onClick={() => file.current?.click()}>{card.photo ? "Change photo" : "Add a photo"}</button>
            {card.photo && <button type="button" className="link" onClick={() => onChange({ ...card, photo: undefined })}>Remove</button>}
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run(async () => { onChange({ ...card, photo: await shrinkPhoto(f) }); setFlipped(false); }); }} />
            <p className="about">Shows on the printed card and in links you send. QR codes are too small to hold it.</p>
          </div>
        </fieldset>

        <fieldset>
          <legend>Back</legend>
          <div className="pair">
            <Input card={card} field="phone" label="Phone" onChange={set} type="tel" autoComplete="tel" />
            <Input card={card} field="email" label="Email" onChange={set} type="email" autoComplete="email" {...extra} hint={card.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(card.email) ? "This doesn't look like an email address yet." : ""} />
          </div>
          <Input card={card} field="web" label="Website" onChange={set} inputMode="url" {...extra} hint={card.web && !webUrl(card.web) ? "Use an address like example.com." : ""} />
          <div className="pair">
            <Input card={card} field="linkedin" label="LinkedIn username" onChange={set} {...extra} placeholder="mira-kapoor" />
            <Input card={card} field="github" label="GitHub username" onChange={set} {...extra} placeholder="mirak" />
          </div>
          <div className="pair">
            <Input card={card} field="x" label="X username" onChange={set} {...extra} placeholder="mirak" />
            <Input card={card} field="instagram" label="Instagram username" onChange={set} {...extra} placeholder="mira.builds" />
          </div>
          <Input card={card} field="note" label="A line about you" onChange={set} />
        </fieldset>

        <fieldset className="send">
          <legend>Hand it out</legend>
          <p className="about">Your details are stored inside the link and QR code, so anyone who has them can read the card. Editing the card makes a new code; ones you printed keep the old details.</p>
          <div className="row">
            <button type="button" className="btn" disabled={!named || busy} onClick={() => run(async () => { if (!(await shareUrl(`${card.name}'s card`, shareLink(card)))) say("Link copied."); })}>Share link</button>
            <button type="button" className="btn quiet" disabled={!named || busy} onClick={() => run(async () => setCode(qrMatrix(card)))}>Show QR code</button>
            <button type="button" className="btn quiet" disabled={!named || busy} onClick={() => run(() => printFiles(["front", "back"]))}>Print files</button>
          </div>
          {named ? <p className="about">Print files are 88 × 55 mm PNGs at 508 dpi, front and back. {card.style === "engraved" ? "Gilt prints as flat gold. " : card.style === "foil" ? "Foil prints as flat silver. " : ""}The QR code holds {pack(card).length} bytes.</p> : <p className="about">Add your name first.</p>}
        </fieldset>
        {!isApp && <p className="about">HoloCard is also an Android app. <a href="https://github.com/agreeablestructure95/holocard-app/releases/latest/download/HoloCard.apk">Download the APK</a> or <a href="https://github.com/agreeablestructure95/holocard-app" target="_blank" rel="noreferrer">read the code</a>.</p>}
      </form>
      {code && <Code matrix={code} name={card.name} onClose={() => setCode(null)} />}
    </div>
  );
}

function Code({ matrix, name, onClose }: { matrix: Matrix; name: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), n = matrix.size + 8;
  useEffect(() => { box.current?.showModal(); }, []);
  const path = useMemo(() => {
    let d = "";
    for (let r = 0; r < matrix.size; r++) for (let c = 0; c < matrix.size; c++) if (matrix.dark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return d;
  }, [matrix]);
  return (
    <dialog ref={box} className="code tooled" onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current?.close(); }} aria-label="QR code">
      <svg viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label={`QR code for ${name}'s card`}><path fill="#fff" d={`M0 0h${n}v${n}h-${n}z`} /><path d={path} /></svg>
      <p>Scan with any phone camera to open the card. Scan it inside HoloCard to see it in AR.</p>
      <button className="btn" onClick={() => box.current?.close()}>Done</button>
    </dialog>
  );
}

type MotionAsk = { requestPermission?: () => Promise<string> };

function Show({ card, kept, onKeep, say }: { card: Card; kept: boolean; onKeep: () => void; say: (m: string) => void }) {
  const [flipped, setFlipped] = useState(false), [error, setError] = useState(""), [tucks, setTucks] = useState(0);
  const ask = typeof DeviceOrientationEvent === "undefined" ? undefined : (DeviceOrientationEvent as unknown as MotionAsk).requestPermission;
  const [motion, setMotion] = useState(!!ask && matchMedia("(pointer: coarse)").matches);
  const save = () => saveFiles([{ name: `${slug(card)}.vcf`, blob: new Blob([vcard(card)], { type: "text/vcard" }) }]).catch(() => say("The contact file could not be made."));
  return (
    <div className="show">
      <section className="view" aria-label={`${card.name}'s card`}>
        <Stage card={card} tucks={tucks} flipped={flipped} onFlip={() => setFlipped((f) => !f)} onLink={open} onError={setError} />
        <div className="pocket tooled">
          <button className="link" onClick={() => setFlipped(!flipped)}>{flipped ? "Show the front" : "Show the back"}</button>
          {flipped && <p>Tap a line to open it.</p>}
          {motion && !flipped && <button className="link" onClick={() => { setMotion(false); void ask?.().catch(() => {}); }}>Move it by tilting the phone</button>}
          {error && <p>{error}</p>}
        </div>
      </section>
      <section className="who">
        <h1>{card.name}</h1>
        {(card.role || card.org) && <p className="job">{[card.role, card.org].filter(Boolean).join(", ")}</p>}
        {card.note && <p className="note">{card.note}</p>}
        <div className="row">
          <button className="btn" onClick={save}>Save contact</button>
          <button className="btn quiet" onClick={() => { setTucks(tucks + 1); onKeep(); }} disabled={kept}>{kept ? "Kept" : "Keep this card"}</button>
        </div>
        <ul className="ways">
          {actions(card).map((a) => <li key={a.field}><a href={a.href} onClick={(e) => { e.preventDefault(); open(a.href); }}><span>{a.label}</span><b>{a.text}</b></a></li>)}
        </ul>
        <div className="next">
          <p>Holding the printed card? <a href="#/scan">See it stand up in AR</a></p>
          <p><a href="#/">Make your own card</a></p>
        </div>
      </section>
    </div>
  );
}

function Cards({ list, onSee, onForget }: { list: Kept[]; onSee: (c: Card) => void; onForget: (c: Card) => void }) {
  const [q, setQ] = useState("");
  if (!list.length) return <section className="empty"><h1>No cards yet</h1><p>Cards you scan are kept here, on this device only.</p><a className="btn" href="#/scan">Scan a card</a></section>;
  const hit = list.filter(({ card: c }) => `${c.name} ${c.role} ${c.org} ${c.note}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <section className="cards">
      <div className="cards-head"><h1>Your cards</h1>{list.length > 4 && <label className="field"><span>Find a card</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>}</div>
      {!hit.length && <p>No card matches "{q}".</p>}
      <ul>{hit.map(({ card, at }) => <Thumb key={`${at}${card.name}`} card={card} at={at} onSee={onSee} onForget={onForget} />)}</ul>
    </section>
  );
}

function Thumb({ card, at, onSee, onForget }: { card: Card; at: number; onSee: (c: Card) => void; onForget: (c: Card) => void }) {
  const [src, setSrc] = useState(""), [sure, setSure] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      await fontsReady();
      await preparePhoto(card);
      const big = flatten(paintFront(card), card), el = document.createElement("canvas");
      el.width = 640; el.height = 400;
      const c = el.getContext("2d")!;
      c.imageSmoothingQuality = "high";
      c.drawImage(big, 0, 0, 640, 400);
      if (live) setSrc(el.toDataURL("image/jpeg", 0.85));
    })();
    return () => { live = false; };
  }, [card]);
  return (
    <li className="slot">
      <button className="thumb" onClick={() => onSee(card)} aria-label={`Open ${card.name}'s card`}>{src ? <img src={src} width="640" height="400" alt="" /> : <span className="blank" />}</button>
      <div className="slip tooled">
        <button className="name" onClick={() => onSee(card)} tabIndex={-1}><b>{card.name}</b><span>{[card.role, card.org].filter(Boolean).join(", ")}</span></button>
        <p><time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</time>
          <button className="link" onClick={() => (sure ? onForget(card) : setSure(true))} onBlur={() => setSure(false)}>{sure ? "Remove for good" : "Remove"}</button></p>
      </div>
    </li>
  );
}
