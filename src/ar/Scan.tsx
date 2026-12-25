import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { readLink, readLive } from "../card/codec.ts";
import { actions } from "../card/contact.ts";
import { fontsReady } from "../card/paint.ts";
import type { Card } from "../card/types.ts";
import { CardModel, flat } from "../scene/model.ts";
import { lights } from "../scene/Stage.tsx";
import { open } from "../ui/device.ts";
import { guessFocal, poseFromCorners, type Pose } from "./pose.ts";
import { Tracker } from "./tracker.ts";

const HOLD = 900; // ms the card stays after the code is lost to blur

function plate(label: string, text: string, href: string) {
  const el = document.createElement("canvas");
  el.width = 640; el.height = 200;
  const c = el.getContext("2d")!;
  c.fillStyle = "#4a131d"; c.fillRect(0, 0, 640, 200);
  c.strokeStyle = "#c9a65c"; c.lineWidth = 3; c.beginPath(); c.roundRect(15, 15, 610, 170, 10); c.stroke();
  c.fillStyle = "#f4ecda"; c.textBaseline = "middle"; c.textAlign = "center";
  c.font = '500 70px "Libre Baskerville Variable", serif';
  c.fillText(label, 320, 78, 600);
  c.fillStyle = "#dfcfb4"; c.font = '400 36px "Libre Baskerville Variable", serif';
  let t = text;
  while (c.measureText(t).width > 560 && t.length > 4) t = `${t.slice(0, -2).replace(/…$/, "")}…`;
  c.fillText(t, 320, 148);
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const m = new THREE.Mesh(flat(0.97, 0.303, 0.05), new THREE.MeshBasicMaterial({ map, toneMapped: false, side: THREE.DoubleSide }));
  m.userData.href = href;
  return m;
}

const CAMERA_ERRORS: Record<string, string> = {
  NotAllowedError: "HoloCard needs the camera to find a card. Allow it in your browser or phone settings, then try again.",
  NotFoundError: "No camera was found on this device.",
  NotReadableError: "Another app is using the camera. Close it and try again.",
};

export function Scan({ onCard, find, onSee }: { onCard: (c: Card) => void; find: (live: string) => Promise<Card>; onSee: (c: Card) => void }) {
  const video = useRef<HTMLVideoElement>(null), host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(""), [seen, setSeen] = useState<Card | null>(null), [tracking, setTracking] = useState(false), [other, setOther] = useState(false), [tries, setTries] = useState(0);
  const cb = useRef(onCard);
  cb.current = onCard;
  const look = useRef(find), [wait, setWait] = useState("");
  look.current = find;

  useEffect(() => {
    let live = true, stream: MediaStream | null = null, tracker: Tracker | null = null, frame = 0;
    const v = video.current!, el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true }); } catch { setError("This browser has 3D graphics turned off."); return; }
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.toneMapping = THREE.NeutralToneMapping;
    el.append(renderer.domElement);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.05, 100), root = new THREE.Group(), lift = new THREE.Group();
    lights(renderer, scene);
    const model = new CardModel(renderer.capabilities.getMaxAnisotropy()), plates = new THREE.Group();
    lift.add(model, plates);
    root.add(lift);
    root.matrixAutoUpdate = false;
    root.visible = false;
    scene.add(root);

    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1;
    let text = "", pose: Pose | null = null, at = -1e9, rise = 0, last = 0, ready = false;
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), wantPos = new THREE.Vector3(), wantQuat = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), m4 = new THREE.Matrix4();

    const dress = async (card: Card) => {
      ready = false;
      await fontsReady();
      if (!live) return;
      model.set(card);
      plates.clear();
      const list = actions(card).slice(0, 6), cols = 2;
      list.forEach((a, i) => {
        const p = plate(a.label, a.text, a.href), row = Math.floor(i / cols), n = Math.min(cols, list.length - row * cols);
        p.position.set(((i % cols) - (n - 1) / 2) * 1.02, -0.8 - row * 0.35, 0.14);
        plates.add(p);
      });
      ready = true;
    };

    const sight = ({ text: t, corners, at: now }: { text: string; corners: { x: number; y: number }[]; at: number }) => {
      if (t !== text) {
        const code = readLive(t), card = code ? null : readLink(t);
        setOther(!card && !code);
        if (!card && !code) return;
        text = t; pose = null; rise = 0; ready = false;
        setSeen(card); setWait("");
        if (card) { cb.current(card); void dress(card); }
        else {
          // a live card: the code only says where the latest version is
          setWait("Getting the card");
          look.current(code!).then((c) => { if (!live || text !== t) return; setWait(""); setSeen(c); void dress(c); }, (e: Error) => {
            if (!live || text !== t) return;
            setWait(e.message);
            setTimeout(() => { if (text === t) text = ""; }, 4000); // then try again
          });
        }
      }
      const W = v.videoWidth, H = v.videoHeight, p = poseFromCorners(corners, guessFocal(W, H), W / 2, H / 2, now - at < HOLD ? pose : null);
      if (!p || p.error > 12) return;
      const fresh = now - at > HOLD, { R, t: T } = p;
      pose = p; at = now;
      wantPos.set(T[0], -T[1], -T[2]);
      m4.set(R[0], R[1], R[2], 0, -R[3], -R[4], -R[5], 0, -R[6], -R[7], -R[8], 0, 0, 0, 0, 1);
      wantQuat.setFromRotationMatrix(m4);
      if (fresh) { pos.copy(wantPos); quat.copy(wantQuat); rise = 0; }
    };

    const size = () => {
      const w = el.clientWidth, h = el.clientHeight, W = v.videoWidth, H = v.videoHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      if (!W) return;
      // the video fills the screen and is cropped; match the 3D camera to what is left
      const scale = Math.max(w / W, h / H);
      camera.fov = (2 * Math.atan(h / scale / 2 / guessFocal(W, H)) * 180) / Math.PI;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };

    const loop = (t: number) => {
      if (!live) return;
      frame = requestAnimationFrame(loop);
      tracker?.look();
      const dt = Math.min(0.05, (t - last) / 1000 || 0.016), here = performance.now() - at < HOLD && ready;
      last = t;
      setTracking(here);
      rise += ((here ? 1 : 0) - rise) * (1 - Math.exp(-dt * (here ? 4.5 : 9)));
      root.visible = ready && rise > 0.01;
      if (root.visible) {
        const k = 1 - Math.exp(-dt * 22);
        pos.lerp(wantPos, k); quat.slerp(wantQuat, k);
        root.matrix.compose(pos, quat, one);
        // the card lifts off the code and leans back so it faces whoever holds the phone
        model.scale.setScalar(1.28 * (0.25 + 0.75 * rise));
        model.position.set(0, 1.2 * rise, 0.1 + 0.62 * rise + Math.sin(t / 900) * 0.025 * calm);
        model.rotation.set(0.42 * rise, Math.sin(t / 1700) * 0.12 * calm, 0);
        plates.children.forEach((p, i) => p.scale.setScalar(Math.max(0.001, Math.min(1, rise * 2.4 - 1 - i * 0.07))));
      }
      renderer.render(scene, camera);
      if (import.meta.env.DEV || location.search.includes("probe")) (window as unknown as Record<string, unknown>).__ar = { here, rise, ms: tracker?.ms, time: v.currentTime, pose, matrix: root.matrix.toArray(), proj: camera.projectionMatrix.toArray() };
    };

    const tap = (e: PointerEvent) => {
      if (!root.visible) return;
      const r = el.getBoundingClientRect(), ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      const hit = ray.intersectObjects(plates.children)[0];
      if (hit) open(hit.object.userData.href);
    };
    el.addEventListener("pointerup", tap);
    const ro = new ResizeObserver(size);
    ro.observe(el);
    v.addEventListener("loadedmetadata", size);
    v.addEventListener("resize", size); // the picture turns with the phone

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't open the camera. Try Chrome, Safari or Firefox.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (!live) { stream.getTracks().forEach((t) => t.stop()); return; }
      v.srcObject = stream;
      await v.play();
      size();
      tracker = new Tracker(v, sight);
      frame = requestAnimationFrame(loop);
    })().catch((e: Error) => { if (live) setError(CAMERA_ERRORS[e.name] ?? e.message); });

    return () => {
      live = false;
      cancelAnimationFrame(frame);
      tracker?.stop();
      stream?.getTracks().forEach((t) => t.stop());
      ro.disconnect();
      model.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [tries]);

  return (
    <div className="scan">
      <video ref={video} playsInline muted />
      <div className="ar" ref={host} />
      {error ? (
        <div className="scan-note solid">
          <p>{error}</p>
          <button className="btn" onClick={() => { setError(""); setTries(tries + 1); }}>Try again</button>
        </div>
      ) : (
        <>
          {!tracking && !seen && <div className="aim" aria-hidden="true"><i /><i /><i /><i /></div>}
          <div className="scan-note" data-slim={tracking || undefined} role="status">
            {wait ? <p>{wait}</p> : tracking && seen ? (
              <><p><b>{seen.name}</b><span>Kept in your cards</span></p><button className="btn" onClick={() => onSee(seen)}>Open card</button></>
            ) : other ? <p>That QR code isn't a HoloCard.</p>
              : seen ? <><p>Point at the QR code to bring the card back.</p><button className="btn" onClick={() => onSee(seen)}>Open card</button></>
                : <p>Point the camera at the QR code on a HoloCard, printed or on a screen.</p>}
          </div>
        </>
      )}
    </div>
  );
}
