// Draws a card at print resolution. The same drawing feeds the 3D model, the
// AR view and the files for the printer.
//   color: what is printed   foil: where the foil goes   press: how deep type sits
import { actions } from "./contact.ts";
import { qrMatrix } from "./qr.ts";
import { STYLES, type Tone } from "./styles.ts";
import type { Card } from "./types.ts";

export const W = 1760, H = 1100; // 88 x 55 mm, 508 dpi
export type Face = { color: HTMLCanvasElement; foil: HTMLCanvasElement; press: HTMLCanvasElement; links: Link[] };
export type Link = { href: string; x: number; y: number; w: number; h: number }; // where a printed line can be tapped
type Ctx = CanvasRenderingContext2D;

const DISPLAY = { engraved: '"Libre Baskerville Variable"', foil: '"Jost Variable"', cotton: '"Bodoni Moda Variable"', prism: '"Unbounded Variable"', index: '"Courier Prime"' };
export const fontsReady = () => Promise.all([
  ...Object.values(DISPLAY).flatMap((f) => [`400 40px ${f}`, `700 40px ${f}`]), '500 40px "Jost Variable"', '500 40px "Bodoni Moda Variable"', 'italic 400 40px "Bodoni Moda Variable"', 'italic 400 40px "Libre Baskerville Variable"', '500 40px "Unbounded Variable"',
].map((f) => document.fonts.load(f, "Aa"))).catch(() => {});

function face(stock: string): Face & { c: Ctx; f: Ctx; p: Ctx } {
  const make = (fill: string) => {
    const el = document.createElement("canvas");
    el.width = W; el.height = H;
    const x = el.getContext("2d")!;
    x.fillStyle = fill;
    x.fillRect(0, 0, W, H);
    return [el, x] as const;
  };
  const [color, c] = make(stock), [foil, f] = make("#000"), [press, p] = make("#fff");
  return { color, foil, press, links: [], c, f, p };
}

// A steady random stream from the name, so a card always looks the same.
function seeded(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

type Text = { size: number; font: string; weight?: number; width?: number; align?: CanvasTextAlign; track?: number; fill?: string; italic?: boolean };

// Shrinks to fit; a long name must never run off the card.
function setType(x: Ctx, text: string, t: Text): number {
  let size = t.size;
  const apply = () => {
    x.font = `${t.italic ? "italic " : ""}${t.weight ?? 400} ${size}px ${t.font}, "Libre Baskerville Variable", serif`;
    if ("letterSpacing" in x) x.letterSpacing = `${(t.track ?? 0) * size}px`;
  };
  apply();
  const w = x.measureText(text).width;
  if (t.width && w > t.width) { size *= t.width / w; apply(); }
  x.textAlign = t.align ?? "left";
  x.textBaseline = "alphabetic";
  return size;
}
function type(ctxs: [Ctx, string][], text: string, px: number, py: number, t: Text): number {
  let size = t.size;
  for (const [x, fill] of ctxs) { size = setType(x, text, t); x.fillStyle = fill; x.fillText(text, px, py); }
  return size;
}

const photos = new Map<string, HTMLImageElement>();
export async function preparePhoto(card: Card): Promise<void> {
  if (!card.photo || photos.has(card.photo)) return;
  const img = new Image();
  img.src = card.photo;
  await img.decode().then(() => { photos.clear(); photos.set(card.photo!, img); }).catch(() => {});
}

function drawPhoto(x: Ctx, card: Card, px: number, py: number, s: number, tint?: [string, string]) {
  const img = card.photo && photos.get(card.photo);
  if (!img) return;
  const n = Math.round(s), el = document.createElement("canvas");
  el.width = el.height = n;
  const g = el.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, n, n);
  if (tint) { // printed in the card's own ink
    const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const [a, b] = [rgb(tint[0]), rgb(tint[1])], d = g.getImageData(0, 0, n, n);
    for (let i = 0; i < d.data.length; i += 4) {
      const l = (d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11) / 255;
      for (let k = 0; k < 3; k++) d.data[i + k] = a[k] + (b[k] - a[k]) * l;
    }
    g.putImageData(d, 0, 0);
  }
  x.drawImage(el, px, py, s, s);
}

const details = (card: Card) => actions(card).map((a) => ({ href: a.href, text: a.field === "linkedin" ? `in/${a.href.split("/in/")[1]}` : a.field === "github" ? a.href.slice(8) : ["x", "instagram"].includes(a.field) ? `@${a.href.split("/").pop()}` : a.text }))
  .map((d) => { try { return { ...d, text: decodeURIComponent(d.text) }; } catch { return d; } });

export function paintFront(card: Card): Face {
  const style = STYLES[card.style], tone = style.tones[card.tone], F = face(tone.stock);
  const has = !!(card.photo && photos.get(card.photo));
  ({ engraved: frontEngraved, foil: frontFoil, cotton: frontCotton, prism: frontPrism, index: frontIndex })[card.style](F, card, tone, has);
  return F;
}

function laid(c: Ctx, tone: Tone) {
  // the faint lines a wire mould leaves in laid paper
  const r = seeded("laid");
  for (let y = 0; y < H; y += 6) { c.fillStyle = `rgba(${tone.name === "Ivory" ? "120,96,50" : "255,240,215"},${0.02 + r() * 0.03})`; c.fillRect(0, y, W, 2); }
}

function gilt(f: Ctx) {
  // a double rule with the corners cut in, as on old visiting cards
  f.strokeStyle = "#fff";
  for (const [m, q, w] of [[62, 52, 7], [84, 46, 2.5]]) {
    f.lineWidth = w;
    f.beginPath();
    for (const [x, y, a] of [[m, m, 0], [W - m, m, 1], [W - m, H - m, 2], [m, H - m, 3]]) f.arc(x, y, q, (Math.PI / 2) * (a + 1), (Math.PI / 2) * a, true);
    f.closePath();
    f.stroke();
  }
}

function frontEngraved({ c, f }: ReturnType<typeof face>, card: Card, tone: Tone, has: boolean) {
  laid(c, tone);
  gilt(f);
  const font = DISPLAY.engraved, dark = tone.name !== "Ivory", mid = has ? W / 2 + 255 : W / 2, w = has ? 890 : W - 420;
  if (has) {
    const s = 430, x = 200, y = (H - s) / 2;
    c.save();
    c.beginPath(); c.ellipse(x + s / 2, H / 2, s * 0.43, s / 2, 0, 0, Math.PI * 2); c.clip();
    drawPhoto(c, card, x, y, s, [dark ? tone.stock : tone.ink, dark ? tone.ink : tone.stock]);
    c.restore();
    f.lineWidth = 6; f.beginPath(); f.ellipse(x + s / 2, H / 2, s * 0.43 + 12, s / 2 + 12, 0, 0, Math.PI * 2); f.stroke();
  }
  const low = card.org ? 0 : 46, name: [Ctx, string][] = dark ? [[c, tone.ink], [f, "#fff"]] : [[c, tone.ink]];
  type(name, card.name, mid, 500 + low, { size: 142, font, weight: 400, width: w, align: "center" });
  type([[c, tone.ink]], card.role, mid, 606 + low, { size: 54, font, italic: true, width: w, align: "center" });
  if (card.org) {
    f.fillStyle = "#fff"; f.fillRect(mid - 110, 688, 220, 3);
    f.save(); f.translate(mid, 689.5); f.rotate(Math.PI / 4); f.fillRect(-9, -9, 18, 18); f.restore();
    type([[c, tone.ink]], card.org.toUpperCase(), mid, 800, { size: 44, font, weight: 500, width: w, align: "center", track: 0.16 });
  }
}

function frontFoil({ c, f }: ReturnType<typeof face>, card: Card, tone: Tone, has: boolean) {
  // a fan of rays behind the name; its spacing comes from the name
  const r = seeded(card.name), cx = W * (0.78 + r() * 0.1), cy = H * 1.02, n = 26 + Math.floor(r() * 14);
  f.save();
  f.strokeStyle = "#fff";
  for (let i = 0; i <= n; i++) {
    const a = Math.PI + (i / n) * Math.PI;
    f.lineWidth = i % 2 ? 2.5 : 5;
    f.beginPath();
    f.moveTo(cx + Math.cos(a) * 190, cy + Math.sin(a) * 190);
    f.lineTo(cx + Math.cos(a) * (i % 2 ? 560 : 640), cy + Math.sin(a) * (i % 2 ? 560 : 640));
    f.stroke();
  }
  for (const [rad, w] of [[190, 6], [168, 3], [664, 6], [684, 2.5]]) { f.lineWidth = w; f.beginPath(); f.arc(cx, cy, rad, Math.PI, 0); f.stroke(); }
  f.lineWidth = 5; f.strokeRect(56, 56, W - 112, H - 112);
  f.lineWidth = 2; f.strokeRect(74, 74, W - 148, H - 148);
  f.restore();
  if (has) {
    drawPhoto(c, card, W - 480, 130, 340, [tone.stock, tone.ink]);
    f.fillStyle = "#000"; f.fillRect(W - 480, 130, 340, 340);
    f.lineWidth = 5; f.strokeStyle = "#fff"; f.strokeRect(W - 490, 120, 360, 360);
  }
  const x = 150, w = has ? W - 700 : W - 300;
  type([[f, "#fff"], [c, tone.ink]], card.name.toUpperCase(), x, 330, { size: 138, font: DISPLAY.foil, weight: 500, width: w, track: 0.06 });
  type([[c, tone.ink]], card.role, x, 436, { size: 58, font: DISPLAY.foil, weight: 400, width: w });
  type([[c, tone.ink]], card.org, x, H - 150, { size: 58, font: DISPLAY.foil, weight: 500, width: 760, track: 0.02 });
}

function frontCotton({ c, p }: ReturnType<typeof face>, card: Card, tone: Tone, has: boolean) {
  // paper fibre
  const r = seeded("cotton");
  for (let i = 0; i < 5200; i++) {
    c.fillStyle = `rgba(${r() < 0.5 ? "120,110,100" : "255,255,255"},${0.05 + r() * 0.1})`;
    c.fillRect(r() * W, r() * H, 1 + r() * 7, 1 + r() * 2);
  }
  const mid = has ? W / 2 + 230 : W / 2, w = has ? 1000 : W - 340;
  if (has) drawPhoto(c, card, 190, H / 2 - 215, 430, [tone.ink, tone.stock]);
  const ink: [Ctx, string][] = [[c, tone.ink], [p, "#000"]];
  const block = card.org ? 0 : 40;
  type(ink, card.name, mid, 520 + block, { size: 176, font: DISPLAY.cotton, weight: 500, width: w, align: "center" });
  type(ink, card.role, mid, 640 + block, { size: 60, font: DISPLAY.cotton, italic: true, width: w, align: "center" });
  for (const [x] of ink) x.fillRect(mid - 46, 716 + block, 92, 5);
  type(ink, card.org, mid, 830, { size: 54, font: DISPLAY.cotton, weight: 500, width: w, align: "center" });
}

function frontPrism({ c, f }: ReturnType<typeof face>, card: Card, tone: Tone, has: boolean) {
  // two families of rings; where they cross, moire moves as the card turns
  const r = seeded(card.name + "~");
  f.fillStyle = "#8a8a8a"; f.fillRect(0, 0, W, H);
  f.strokeStyle = "#fff";
  for (let k = 0; k < 2; k++) {
    const x = W * (0.1 + r() * 0.8), y = H * (k ? -0.15 - r() * 0.4 : 1.1 + r() * 0.4), gap = 13 + r() * 6;
    f.lineWidth = gap * 0.42;
    for (let q = gap; q < W * 1.5; q += gap) { f.beginPath(); f.arc(x, y, q, 0, Math.PI * 2); f.stroke(); }
  }
  const ink = (text: string, x: number, y: number, t: Text) => type([[c, tone.ink], [f, "#000"]], text, x, y, t);
  if (has) { drawPhoto(c, card, W - 500, H - 500, 500, [tone.ink, tone.stock]); f.fillStyle = "#1c1c1c"; f.fillRect(W - 500, H - 500, 500, 500); }
  // one or two lines, as large as they will go
  const words = card.name.split(" "), cutAt = Math.ceil(words.length / 2);
  const lines = words.length > 1 ? [words.slice(0, cutAt).join(" "), words.slice(cutAt).join(" ")] : words;
  lines.forEach((l, i) => ink(l, 96, 290 + i * 200, { size: 200, font: DISPLAY.prism, weight: 700, width: W - 200, track: -0.03 }));
  ink(card.role, 104, H - 190, { size: 50, font: DISPLAY.prism, weight: 500, width: has ? 1080 : W - 210 });
  ink(card.org, 104, H - 108, { size: 50, font: DISPLAY.prism, weight: 400, width: has ? 1080 : W - 210 });
}

function rules(c: Ctx) {
  c.fillStyle = "#c9414f"; c.fillRect(0, 226, W, 5);
  c.fillStyle = "#7fa6cf";
  for (let y = 330; y < H; y += 100) c.fillRect(0, y, W, 3);
}

function frontIndex({ c }: ReturnType<typeof face>, card: Card, tone: Tone, has: boolean) {
  rules(c);
  const w = has ? 1090 : W - 220, put = (text: string, y: number, size = 66, weight = 400, width = w) => type([[c, tone.ink]], text, 110, y, { size, font: DISPLAY.index, weight, width });
  put(card.name, 186, 112, 700, W - 220);
  let y = 318;
  for (const line of [card.role, card.org, ...wrap(c, card.note, 66, w)]) if (line) { put(line, y); y += 100; }
  if (has) {
    c.save();
    c.translate(W - 330, 610);
    c.rotate(0.045);
    c.shadowColor = "rgba(0,0,0,.28)"; c.shadowBlur = 26; c.shadowOffsetY = 10;
    c.fillStyle = "#fff"; c.fillRect(-225, -235, 450, 510);
    c.shadowColor = "transparent";
    drawPhoto(c, card, -200, -210, 400);
    c.fillStyle = "rgba(232,226,196,.86)"; c.fillRect(-75, -272, 150, 66);
    c.restore();
  }
}

function wrap(x: Ctx, text: string, size: number, width: number): string[] {
  if (!text) return [];
  x.font = `400 ${size}px ${DISPLAY.index}`;
  if ("letterSpacing" in x) x.letterSpacing = "0px";
  const lines = [""];
  for (const word of text.split(" ")) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (x.measureText(next).width > width && lines.at(-1)) lines.push(word); else lines[lines.length - 1] = next;
  }
  return lines.slice(0, 5);
}

export function paintBack(card: Card): Face {
  const style = STYLES[card.style], tone = style.tones[card.tone], F = face(tone.stock), { c, f, p } = F;
  if (card.style === "index") rules(c);
  if (card.style === "engraved") { laid(c, tone); gilt(f); }
  if (card.style === "prism") { f.fillStyle = "#6a6a6a"; f.fillRect(0, 0, W, H); }

  // The code is always black on white with a clear margin: it has to scan
  // in a dim room, and the camera tracks its corners in AR.
  const m = qrMatrix(card), size = 740, unit = Math.floor(size / (m.size + 8)), full = unit * (m.size + 8), qx = W - full - 130, qy = Math.round((H - full) / 2);
  for (const x of [f]) { x.fillStyle = "#000"; x.fillRect(qx, qy, full, full); }
  c.fillStyle = "#fff"; c.fillRect(qx, qy, full, full);
  c.fillStyle = "#000";
  for (let r = 0; r < m.size; r++) for (let k = 0; k < m.size; k++) if (m.dark(r, k)) c.fillRect(qx + (k + 4) * unit, qy + (r + 4) * unit, unit, unit);

  const font = DISPLAY[card.style], rows = details(card).slice(0, 6), left = card.style === "index" ? 110 : card.style === "engraved" ? 160 : 130, width = qx - left - 80;
  const main: [Ctx, string][] = card.style === "cotton" ? [[c, tone.ink], [p, "#000"]] : card.style === "prism" ? [[c, tone.ink], [f, "#000"]] : [[c, tone.ink]];
  const step = card.style === "index" ? 100 : 86, t: Text = { size: card.style === "prism" ? 42 : card.style === "engraved" ? 46 : 54, font, weight: card.style === "index" || card.style === "engraved" ? 400 : 500, width };
  // a long profile name breaks at a hyphen instead of shrinking to nothing
  const lines = (size: number) => rows.flatMap((d) => {
    setType(c, d.text, { ...t, size, width: undefined });
    const cutAt = c.measureText(d.text).width > width * 1.18 ? d.text.lastIndexOf("-", Math.ceil(d.text.length * 0.7)) : -1;
    return (cutAt > 3 ? [d.text.slice(0, cutAt + 1), d.text.slice(cutAt + 1)] : [d.text]).map((text) => ({ text, href: d.href }));
  });
  const put = (l: { text: string; href: string }, y: number, o: Text) => {
    type(main, l.text, left, y, o);
    F.links.push({ href: l.href, x: left - 40, y: y - step * 0.7, w: width + 60, h: step });
  };
  if (card.style === "index") {
    type(main, card.name, left, 186, { ...t, size: 84, weight: 700, width: qx - left - 60 });
    lines(58).forEach((l, i) => put(l, 318 + i * step, { ...t, size: 58 }));
  } else {
    const all = lines(t.size), top = H / 2 - ((all.length - 1) * step) / 2 + 18;
    all.forEach((l, i) => put(l, top + i * step, t));
  }
  if (card.style === "foil") { f.strokeStyle = "#fff"; f.lineWidth = 5; f.strokeRect(56, 56, W - 112, H - 112); f.strokeRect(qx - 12, qy - 12, full + 24, full + 24); }
  return F;
}

// Printers cannot do holograms from a PNG, so foil is flattened to silver, and gilt to gold.
export function flatten(F: Face, card: Card): HTMLCanvasElement {
  const el = document.createElement("canvas");
  el.width = W; el.height = H;
  const x = el.getContext("2d")!, m = F.foil.getContext("2d")!.getImageData(0, 0, W, H).data;
  x.drawImage(F.color, 0, 0);
  if (card.style === "cotton" || card.style === "index") return el;
  const d = x.getImageData(0, 0, W, H), to = card.style === "engraved" ? [193, 154, 82] : card.style === "foil" ? [214, 220, 226] : [255, 255, 255], k = card.style === "prism" ? 0.35 : 1;
  for (let i = 0; i < m.length; i += 4) for (let j = 0; j < 3; j++) d.data[i + j] += (to[j] - d.data[i + j]) * (m[i] / 255) * k;
  x.putImageData(d, 0, 0);
  return el;
}
