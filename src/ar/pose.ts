// Where the QR code is in space, from its four corners in one camera frame.
//
// The code is flat and square, so its corners fix a homography, and with the
// camera's focal length that splits into a rotation and a translation. A few
// Gauss-Newton steps then minimise the reprojection error directly.
// Units: the code's side is 1. Camera axes: x right, y down, z forward.
export type Pt = { x: number; y: number };
export type Pose = { R: number[]; t: number[]; error: number }; // R is row-major

// corners in the code's own frame: x right, y up, facing +z
const MODEL = [[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]]; // TL, TR, BR, BL

export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: number[]) => { const n = Math.hypot(...a); return a.map((v) => v / n); };

function mul(A: number[], B: number[]): number[] {
  const out = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) out[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j];
  return out;
}

function rodrigues(w: number[]): number[] {
  const a = Math.hypot(...w);
  if (a < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const [x, y, z] = w.map((v) => v / a), c = Math.cos(a), s = Math.sin(a), k = 1 - c;
  return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
}

const project = (R: number[], t: number[], [X, Y]: number[]) => {
  const x = R[0] * X + R[1] * Y + t[0], y = R[3] * X + R[4] * Y + t[1], z = R[6] * X + R[7] * Y + t[2];
  return [x / z, y / z, z];
};

function refine(R: number[], t: number[], pts: number[][]): { R: number[]; t: number[]; e: number } {
  const residual = (R: number[], t: number[]) => pts.flatMap((p, i) => { const q = project(R, t, MODEL[i]); return [q[0] - p[0], q[1] - p[1]]; });
  const cost = (r: number[]) => r.reduce((s, v) => s + v * v, 0);
  let r = residual(R, t), e = cost(r), damp = 1e-6;
  for (let it = 0; it < 15; it++) {
    const J: number[][] = [];
    for (let k = 0; k < 6; k++) {
      const d = [0, 0, 0, 0, 0, 0];
      d[k] = 1e-6;
      const r2 = residual(mul(rodrigues(d.slice(0, 3)), R), t.map((v, i) => v + d[3 + i]));
      J.push(r2.map((v, i) => (v - r[i]) / 1e-6));
    }
    const A = J.map((a, i) => J.map((b, j) => a.reduce((s, v, k) => s + v * b[k], 0) + (i === j ? damp : 0)));
    const step = solve(A, J.map((a) => -a.reduce((s, v, k) => s + v * r[k], 0)));
    if (!step) break;
    const R2 = mul(rodrigues(step.slice(0, 3)), R), t2 = t.map((v, i) => v + step[3 + i]);
    const r3 = residual(R2, t2), e3 = cost(r3);
    if (t2[2] > 0 && e3 < e) {
      const small = e - e3 < 1e-14;
      R = R2; t = t2; r = r3; e = e3; damp = Math.max(1e-9, damp / 5);
      if (small) break;
    } else { damp *= 20; if (damp > 1e3) break; }
  }
  return { R, t, e };
}

// corners: pixels, in order TL, TR, BR, BL as printed. focal: pixels.
export function poseFromCorners(corners: Pt[], focal: number, cx: number, cy: number, near?: Pose | null): Pose | null {
  const pts = corners.map((p) => [(p.x - cx) / focal, (p.y - cy) / focal]);
  const A: number[][] = [], b: number[] = [];
  MODEL.forEach(([X, Y], i) => {
    const [u, v] = pts[i];
    A.push([X, Y, 1, 0, 0, 0, -u * X, -u * Y], [0, 0, 0, X, Y, 1, -v * X, -v * Y]);
    b.push(u, v);
  });
  const h = solve(A, b);
  if (!h) return null;
  const h1 = [h[0], h[3], h[6]], h2 = [h[1], h[4], h[7]], h3 = [h[2], h[5], 1];
  const s = 2 / (Math.hypot(...h1) + Math.hypot(...h2));
  const r1 = unit(h1);
  const r2 = unit(h2.map((v, i) => v - dot(h2, r1) * r1[i]));
  const r3 = cross(r1, r2), t = h3.map((v) => v * s);
  if (!(t[2] > 0) || ![...r1, ...r2].every(Number.isFinite)) return null;
  const R0 = [r1[0], r2[0], r3[0], r1[1], r2[1], r3[1], r1[2], r2[2], r3[2]];

  // A small tilted square looks almost the same as one tilted the other way.
  // Solve from both sides; if they fit equally well, keep the one that
  // continues the last frame instead of letting the card flip.
  const sight = unit(t), n = [R0[2], R0[5], R0[8]], along = dot(n, sight);
  const n2 = n.map((v, i) => 2 * along * sight[i] - v), axis = cross(n, n2), sin = Math.hypot(...axis), ang = Math.atan2(sin, dot(n, n2));
  const mirrored = sin > 1e-6 ? mul(rodrigues(axis.map((v) => (v / sin) * ang)), R0) : R0;
  const one = refine(R0, t, pts), two = refine(mirrored, t, pts);
  const facing = (p: { R: number[]; t: number[] }) => dot([p.R[2], p.R[5], p.R[8]], p.t) < 0;
  let [best, other] = one.e <= two.e ? [one, two] : [two, one];
  if (!facing(best)) [best, other] = [other, best];
  if (!facing(best)) return null;
  if (near && facing(other) && Math.sqrt(other.e) * focal < Math.sqrt(best.e) * focal + 1.5) {
    const like = (p: { R: number[] }) => p.R.reduce((s, v, i) => s + v * near.R[i], 0);
    if (like(other) > like(best) + 0.05) best = other;
  }
  return { R: best.R, t: best.t, error: Math.sqrt(best.e / 4) * focal };
}

// Phones do not tell the browser their focal length. Main cameras in video
// mode cover about 65 degrees across the long side; being a little off only
// changes how deep the card looks, because the corners themselves still match.
export const guessFocal = (w: number, h: number) => Math.max(w, h) / (2 * Math.tan((65 * Math.PI) / 360));

// One-euro filter: steady when the phone is still, quick when it moves.
export class OneEuro {
  private x?: number; private dx = 0; private at = 0;
  constructor(private min = 1.6, private beta = 0.02, private dCut = 1) {}
  next(v: number, t: number): number {
    if (this.x === undefined) { this.x = v; this.at = t; return v; }
    const dt = Math.max(1e-3, (t - this.at) / 1000), a = (c: number) => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.dx += a(this.dCut) * ((v - this.x) / dt - this.dx);
    this.x += a(this.min + this.beta * Math.abs(this.dx)) * (v - this.x);
    this.at = t;
    return this.x;
  }
}
