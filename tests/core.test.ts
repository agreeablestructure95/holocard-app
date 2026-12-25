import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { BASE, clean, fromDigits, pack, qrLink, readLink, shareLink, toDigits } from "../src/card/codec.ts";
import { actions, vcard, webUrl } from "../src/card/contact.ts";
import { qrMatrix } from "../src/card/qr.ts";
import { EMPTY, FIELDS, LIMITS, SAMPLE, type Card } from "../src/card/types.ts";
import { guessFocal, poseFromCorners, type Pose } from "../src/ar/pose.ts";

const full = clean({ ...EMPTY, ...Object.fromEntries(FIELDS.map((f) => [f, "Zq9 é漢x7Kp".repeat(20).slice(0, LIMITS[f])])), style: "index", tone: 2 });

function raster(card: Card, px = 4) {
  const m = qrMatrix(card), n = (m.size + 8) * px, data = new Uint8ClampedArray(n * n * 4).fill(255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.floor(y / px) - 4, c = Math.floor(x / px) - 4;
    if (r >= 0 && c >= 0 && r < m.size && c < m.size && m.dark(r, c)) data.fill(0, (y * n + x) * 4, (y * n + x) * 4 + 3);
  }
  return { data, n, size: m.size };
}

describe("cards in links", () => {
  it("digits round trip at every length", () => {
    for (let n = 1; n < 60; n++) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 97 + n * 31) & 255);
      expect(fromDigits(toDigits(b))).toEqual(b);
      expect(fromDigits(toDigits(new Uint8Array(n).fill(255)))).toEqual(new Uint8Array(n).fill(255));
    }
  });
  it("both kinds of link round trip", () => {
    for (const c of [SAMPLE, full, { ...EMPTY, name: "李小龍 😀" }]) {
      expect(readLink(qrLink(c))).toEqual(clean(c));
      expect(readLink(shareLink(c))).toEqual(clean(c));
    }
  });
  it("the photo goes in the share link only", () => {
    const c = { ...SAMPLE, photo: "data:image/jpeg;base64,/9j/4AAQSkZJRg==" };
    expect(readLink(shareLink(c))?.photo).toBe(c.photo);
    expect(readLink(qrLink(c))?.photo).toBeUndefined();
  });
  it("rejects junk and other sites", () => {
    for (const s of ["", "#", "#123", "#cAAAA", `${BASE}#99999999999999999999999999999`, "#c%%%", qrLink(SAMPLE).replace(BASE, "https://evil.example/"), qrLink(SAMPLE).slice(0, -9)]) {
      const r = readLink(s);
      if (r) expect(r.name.length).toBeLessThanOrEqual(48); // truncated data may still hold a whole name
      if (!s.startsWith(BASE)) expect(r).toBeNull();
    }
  });
  it("QR codes decode back to the card, even a full one", () => {
    for (const c of [SAMPLE, full]) {
      const r = raster(c), hit = jsQR(r.data, r.n, r.n);
      expect(readLink(hit!.data)).toEqual(clean(c));
      console.log(`QR ${r.size}x${r.size}, ${pack(c).length} bytes`);
    }
  });
});

describe("contact details", () => {
  it("never yields an unsafe link", () => {
    const bad = clean({ ...SAMPLE, web: "javascript:alert(1)//.com", linkedin: "../../evil?x=1", email: "a@b?bcc=x@y", phone: "javascript:1", x: "https://x.com/me/status/1" });
    for (const a of actions(bad)) expect(a.href).toMatch(/^(https?:\/\/|tel:\+?\d+$|mailto:)/);
    expect(webUrl("javascript:alert(1)")).toBeNull();
    expect(webUrl("https://user@evil.example")).toBeNull();
    expect(actions(bad).find((a) => a.field === "x")?.href).toBe("https://x.com/me");
    expect(actions(bad).find((a) => a.field === "email")).toBeUndefined();
  });
  it("writes a valid vCard", () => {
    const v = vcard(clean({ ...SAMPLE, org: "Ray; Sons, Ltd", note: "漢".repeat(60) }));
    expect(v).toContain("N:Kapoor;Mira;;;\r\n");
    expect(v).toContain("ORG:Ray\\; Sons\\, Ltd");
    for (const l of v.split("\r\n")) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
  });
});

describe("pose", () => {
  const rot = (ax: number, ay: number, az: number) => {
    const m = (a: number[], b: number[]) => a.map((_, i) => [0, 1, 2].reduce((s, k) => s + a[Math.floor(i / 3) * 3 + k] * b[k * 3 + (i % 3)], 0));
    const [c, s] = [Math.cos, Math.sin], flip = [1, 0, 0, 0, -1, 0, 0, 0, -1]; // facing the camera
    return m(m([1, 0, 0, 0, c(ax), -s(ax), 0, s(ax), c(ax)], m([c(ay), 0, s(ay), 0, 1, 0, -s(ay), 0, c(ay)], [c(az), -s(az), 0, s(az), c(az), 0, 0, 0, 1])), flip);
  };
  const f = guessFocal(1280, 720), corners = (R: number[], t: number[]) => [[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]].map(([X, Y]) => {
    const z = R[6] * X + R[7] * Y + t[2];
    return { x: (f * (R[0] * X + R[1] * Y + t[0])) / z + 640, y: (f * (R[3] * X + R[4] * Y + t[1])) / z + 360 };
  });
  const angle = (A: number[], B: number[]) => (Math.acos(Math.min(1, Math.max(-1, (A.reduce((s, v, i) => s + v * B[i], 0) - 1) / 2))) * 180) / Math.PI;
  it("recovers known poses exactly", () => {
    for (const [x, y, z, d] of [[0, 0, 0, 4], [0.7, 0.2, 0.3, 3], [-0.9, 0.4, 2, 5], [0.3, -1, -1, 6], [1.1, 0, 0, 3]]) {
      const R = rot(x, y, z), t = [0.4, -0.3, d], p = poseFromCorners(corners(R, t), f, 640, 360)!;
      expect(angle(p.R, R)).toBeLessThan(0.05);
      p.t.forEach((v, i) => expect(v).toBeCloseTo(t[i], 3));
    }
  });
  it("does not flip between frames when corners are noisy", () => {
    let near: Pose | null = null, seed = 7, worst = 0;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 1.6;
    for (let i = 0; i < 200; i++) {
      const R = rot(0.45 + 0.1 * Math.sin(i / 15), 0.1, 0.2), t = [0, 0, 7];
      near = poseFromCorners(corners(R, t).map((p) => ({ x: p.x + rand(), y: p.y + rand() })), f, 640, 360, near)!;
      if (i > 5) worst = Math.max(worst, angle(near.R, R));
    }
    console.log("worst error with noise", worst.toFixed(1), "degrees");
    expect(worst).toBeLessThan(20);
  });
});
