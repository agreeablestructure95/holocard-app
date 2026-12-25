import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { fontsReady, preparePhoto } from "../card/paint.ts";
import type { Card } from "../card/types.ts";
import { CardModel, type Side } from "./model.ts";

export function lights(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.62;
  pm.dispose();
  const key = new THREE.DirectionalLight("#fff", 1.7);
  key.position.set(-1.5, 3, 3.5);
  scene.add(key);
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

type Spring = { v: number; to: number; at: number };
function pull(s: Spring, stiff: number, damp: number, dt: number) {
  // small fixed steps, so the motion is the same at 60, 90 and 120 Hz
  for (let left = dt; left > 1e-6; left -= 1 / 480) {
    const h = Math.min(left, 1 / 480);
    s.v += (stiff * (s.to - s.at) - damp * s.v) * h;
    s.at += s.v * h;
  }
}
const clamp = (n: number, m: number) => Math.max(-m, Math.min(m, n));

// The card above its leather pocket: drag to turn, tap to flip, tilt the phone to
// catch the foil. It slides out of the pocket, and back in to change stock
// or when its owner has changed it.
export function Stage({ card, flipped, tucks = 0, rev = 0, onFlip, onLink, onError }: { card: Card; flipped: boolean; tucks?: number; rev?: number; onFlip: () => void; onLink?: (href: string) => void; onError?: (m: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ set: (c: Card, rev: number) => void; flip: (b: boolean) => void; tuck: () => void } | null>(null);
  const flipCb = useRef(onFlip);
  flipCb.current = onFlip;
  const linkCb = useRef(onLink);
  linkCb.current = onLink;

  useEffect(() => {
    const el = host.current!, calm = still();
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" }); } catch { onError?.("This browser has 3D graphics turned off, so the card can't be shown here."); return; }
    renderer.toneMapping = THREE.NeutralToneMapping;
    let ratio = Math.min(2, devicePixelRatio);
    renderer.setPixelRatio(ratio);
    el.append(renderer.domElement);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
    lights(renderer, scene);
    const model = new CardModel(renderer.capabilities.getMaxAnisotropy()), hold = new THREE.Group();
    model.visible = false;
    hold.add(model);
    scene.add(hold);
    // the card's shadow on the leather behind it, painted once
    const sc = document.createElement("canvas");
    sc.width = 256; sc.height = 192;
    const sx = sc.getContext("2d")!;
    // a blurred box as the shadow of one drawn off the canvas: Safari has no canvas filters
    sx.shadowColor = "rgba(0,0,0,.72)"; sx.shadowBlur = 36; sx.shadowOffsetX = 1000;
    sx.fillStyle = "#000"; sx.fillRect(44 - 1000, 44, 168, 104);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.44, 1.85), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    shadow.position.z = -0.5;
    shadow.visible = false;
    scene.add(shadow);

    const rx: Spring = { v: 0, to: 0.1, at: 0.1 }, ry: Spring = { v: 0, to: -0.32, at: -0.32 }, turn: Spring = { v: 0, to: 0, at: 0 }, lift: Spring = { v: 0, to: -2, at: -2 };
    let last = 0, idle = 0, frame = 0, live = true, dirty = true, low = -2;
    const size = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      // keep the whole card in view whatever the shape of the space
      const half = Math.tan((13 * Math.PI) / 180);
      camera.position.z = Math.max(1.98 / camera.aspect, 1.42) / (2 * half) + 0.35;
      low = -(half * (camera.position.z + 0.3) + 0.62);
      if (lift.to < 0) { lift.to = low; if (!model.visible) lift.at = low; }
      camera.updateProjectionMatrix();
      dirty = true;
    };

    // If the phone can't keep up with its own screen, draw fewer pixels instead of fewer frames.
    let best = 1 / 60, slow = 0, seen = 0;
    const pace = (dt: number) => {
      if (++seen < 30) return;
      best = Math.min(best + 2e-6, Math.max(1 / 165, dt));
      slow = Math.max(0, slow + (dt > best * 1.6 ? 1 : -0.35));
      if (slow > 14 && ratio > 1) { ratio = Math.max(1, ratio - 0.25); slow = 0; seen = 0; size(); }
    };

    const draw = (t: number) => {
      if (!live) return;
      frame = requestAnimationFrame(draw);
      const raw = (t - last) / 1000 || 0.016, dt = Math.min(0.05, raw);
      last = t;
      if (!model.visible) return;
      idle += dt;
      // a slow sway shows the foil off, then the card rests and the battery with it
      if (idle > 2.5 && idle < 24 && !calm) {
        const a = Math.min(1, idle - 2.5) * Math.min(1, (24 - idle) / 2);
        ry.to = Math.sin(t / 2100) * 0.38 * a; rx.to = 0.08 + Math.sin(t / 3300) * 0.12 * a;
      }
      const all = [rx, ry, turn, lift];
      if (calm) all.forEach((s) => { s.at = s.to; s.v = 0; });
      const busy = all.some((s) => Math.abs(s.to - s.at) > 1e-4 || Math.abs(s.v) > 1e-4);
      if (!busy && !dirty && !calm) return;
      if (!calm) { pull(rx, 190, 23, dt); pull(ry, 190, 23, dt); pull(turn, 78, 13.5, dt); pull(lift, 95, 15.5, dt); }
      dirty = false;
      const spin = turn.at * Math.PI, off = Math.abs(Math.sin(spin));
      hold.rotation.set(rx.at + clamp(lift.v * 0.045, 0.4), ry.at + spin, 0);
      hold.position.set(0, lift.at, off * 0.25);
      shadow.position.set(0.05 + ry.at * 0.05, lift.at - 0.09, -0.5);
      shadow.scale.x = 0.3 + 0.7 * Math.abs(Math.cos(ry.at + spin));
      renderer.render(scene, camera);
      if (raw < 0.1) pace(raw);
      if (location.search.includes("probe")) (window as unknown as Record<string, unknown>).__stage = { lift: lift.at, turn: turn.at, ratio };
    };

    const ray = new THREE.Raycaster(), spot = new THREE.Vector2();
    const linkAt = (e: PointerEvent) => {
      if (!linkCb.current || turn.at < 0.9) return null;
      const r = el.getBoundingClientRect();
      ray.setFromCamera(spot.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      return model.linkAt(ray);
    };

    let from: { x: number; y: number; tx: number; ty: number; moved: number } | null = null, fx = 0, fy = 0, when = 0;
    const down = (e: PointerEvent) => { from = { x: e.clientX, y: e.clientY, tx: rx.to, ty: ry.to, moved: 0 }; fx = fy = 0; when = e.timeStamp; el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      idle = 0;
      if (from) {
        const dx = e.clientX - from.x, dy = e.clientY - from.y, was = ry.to, wasX = rx.to, dt = Math.max(1, e.timeStamp - when);
        from.moved = Math.max(from.moved, Math.hypot(dx, dy));
        ry.to = clamp(from.ty + dx / 180, 1.2); rx.to = clamp(from.tx + dy / 220, 0.8);
        fx += ((rx.to - wasX) / dt - fx) * 0.4; fy += ((ry.to - was) / dt - fy) * 0.4;
        when = e.timeStamp;
      } else if (e.pointerType === "mouse") {
        const r = el.getBoundingClientRect();
        ry.to = ((e.clientX - r.left) / r.width - 0.5) * 0.9; rx.to = ((e.clientY - r.top) / r.height - 0.5) * 0.5;
        el.style.cursor = linkAt(e) ? "pointer" : "";
      }
    };
    const up = (e: PointerEvent) => {
      if (from && from.moved < 6) { const href = linkAt(e); if (href) linkCb.current!(href); else flipCb.current(); }
      else if (from && e.timeStamp - when < 60) { ry.to = clamp(ry.to + fy * 130, 1.2); rx.to = clamp(rx.to + fx * 130, 0.8); } // let it carry on a little
      from = null;
    };
    let base: [number, number] | null = null;
    const tilt = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null || from) return;
      base ??= [e.beta, e.gamma];
      base[0] += (e.beta - base[0]) * 0.01; base[1] += (e.gamma - base[1]) * 0.01; // forget slowly, so any holding angle works
      const a = (e.gamma - base[1]) / 32, b = (e.beta - base[0]) / 38;
      if (Math.hypot(a, b) > 0.05) idle = 0;
      if (idle < 2.5) { ry.to = clamp(a, 0.7); rx.to = clamp(b, 0.5); }
    };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", () => (from = null));
    addEventListener("deviceorientation", tilt);
    const ro = new ResizeObserver(size);
    ro.observe(el);
    size();
    frame = requestAnimationFrame(draw);

    const wait = (ms: number) => new Promise((ok) => setTimeout(ok, calm ? 0 : ms));
    let want: Card | null = null, busy = false, stock = "", wantRev = 0, shownRev = 0;
    api.current = {
      set: async (c, r) => {
        want = c; wantRev = r;
        if (busy) return;
        busy = true;
        await fontsReady();
        while (want && live) {
          const swap = stock !== "" && (want.style !== stock || wantRev !== shownRev);
          shownRev = wantRev;
          if (swap) { lift.to = low; idle = 0; await wait(260); }
          const now: Card = want;
          want = null;
          await preparePhoto(now);
          if (!live) break;
          const fresh = stock === "" || swap;
          try {
            if (fresh) model.set(now);
            else {
              // the side being looked at first, the other in a later frame
              const seen: Side = turn.to ? "back" : "front";
              model.set(now, seen);
              dirty = true;
              await wait(60);
              if (!live) break;
              model.set(now, seen === "front" ? "back" : "front");
            }
            onError?.("");
          } catch (e) { onError?.((e as Error).message); }
          if (fresh) {
            // send the pictures to the GPU while the card is out of sight
            model.visible = shadow.visible = true;
            renderer.compile(scene, camera);
            model.upload(renderer);
            await wait(30);
            idle = 0;
            lift.to = 0;
          }
          stock = now.style;
          dirty = true;
        }
        busy = false;
      },
      flip: (b) => { turn.to = b ? 1 : 0; idle = 0; rx.to = 0.06; ry.to = 0; },
      tuck: async () => { lift.to = low; idle = 0; await wait(620); lift.to = 0; },
    };
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      removeEventListener("deviceorientation", tilt);
      ro.disconnect();
      model.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
    // eslint-disable-next-line
  }, []);

  const first = useRef("");
  useEffect(() => {
    // a new stock answers the tap at once; typing waits for a pause between letters
    const t = setTimeout(() => api.current?.set(card, rev), first.current === card.style ? 140 : 0);
    first.current = card.style;
    return () => clearTimeout(t);
  }, [card, rev]);
  useEffect(() => { api.current?.flip(flipped); }, [flipped]);
  useEffect(() => { if (tucks) api.current?.tuck(); }, [tucks]);

  return <div ref={host} className="stage" role="img" aria-label={`${card.name || "Blank"} card, ${flipped ? "back" : "front"}. Drag to turn, tap to flip.`} />;
}
