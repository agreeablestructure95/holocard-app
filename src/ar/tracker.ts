// Finds the QR code in each frame. The first look covers the whole picture;
// after that only the area around the last position is read, at full camera
// resolution, which is both faster and more precise.
import { OneEuro, type Pt } from "./pose.ts";
import type { Found } from "./worker.ts";

export type Sight = { text: string; corners: Pt[]; at: number };
type Box = { x: number; y: number; w: number; h: number; k: number };

export class Tracker {
  private worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  private canvas = document.createElement("canvas");
  private ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
  private busy = false; private id = 0; private box!: Box; private last: Pt[] | null = null; private misses = 0;
  private filters: OneEuro[] = []; private started = 0; private stopped = false;
  ms = 0; // rolling time per frame

  constructor(private video: HTMLVideoElement, private onSight: (s: Sight) => void) {
    this.worker.onmessage = ({ data }: MessageEvent<Found>) => this.result(data);
  }

  look() {
    const { videoWidth: W, videoHeight: H } = this.video;
    if (this.busy || this.stopped || !W || this.video.readyState < 2) return;
    let box: Box = { x: 0, y: 0, w: W, h: H, k: Math.min(1, 760 / Math.max(W, H)) };
    if (this.misses % 3 === 1) box.k = Math.min(1, 1280 / Math.max(W, H)); // more detail
    if (this.misses % 3 === 2) { // a small, distant code: enlarge the middle
      const s = Math.min(W, H) * 0.62;
      box = { x: (W - s) / 2, y: (H - s) / 2, w: s, h: s, k: 900 / s };
    }
    if (this.last && this.misses < 2) {
      const xs = this.last.map((p) => p.x), ys = this.last.map((p) => p.y);
      const side = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 1.7 + 40;
      const x = Math.max(0, (Math.min(...xs) + Math.max(...xs) - side) / 2), y = Math.max(0, (Math.min(...ys) + Math.max(...ys) - side) / 2);
      const w = Math.min(W - x, side), h = Math.min(H - y, side);
      if (w > 40 && h > 40) box = { x, y, w, h, k: Math.min(2.5, 560 / Math.max(w, h)) };
    }
    const w = Math.round(box.w * box.k), h = Math.round(box.h * box.k);
    this.canvas.width = w; this.canvas.height = h;
    this.ctx.imageSmoothingQuality = "high";
    this.ctx.drawImage(this.video, box.x, box.y, box.w, box.h, 0, 0, w, h);
    const { data } = this.ctx.getImageData(0, 0, w, h);
    this.box = box;
    this.busy = true;
    this.started = performance.now();
    this.worker.postMessage({ id: ++this.id, buffer: data.buffer, w, h }, [data.buffer]);
  }

  private result(r: Found) {
    this.busy = false;
    if (this.stopped) return;
    const now = performance.now();
    this.ms += (now - this.started - this.ms) * 0.1;
    if (r.text === null) {
      if (++this.misses > 12) { this.last = null; this.filters = []; }
      return;
    }
    const raw = r.corners.map((p) => ({ x: p.x / this.box.k + this.box.x, y: p.y / this.box.k + this.box.y }));
    const jump = this.last ? Math.max(...raw.map((p, i) => Math.hypot(p.x - this.last![i].x, p.y - this.last![i].y))) : Infinity;
    if (jump > 0.8 * Math.hypot(raw[2].x - raw[0].x, raw[2].y - raw[0].y)) this.filters = []; // moved too far to be the same motion
    if (!this.filters.length) this.filters = Array.from({ length: 8 }, () => new OneEuro());
    this.last = raw;
    this.misses = 0;
    this.onSight({ text: r.text, corners: raw.map((p, i) => ({ x: this.filters[i * 2].next(p.x, now), y: this.filters[i * 2 + 1].next(p.y, now) })), at: now });
  }

  stop() { this.stopped = true; this.worker.terminate(); }
}
