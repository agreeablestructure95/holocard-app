import * as THREE from "three";
import { H, W, paintBack, paintFront, type Face, type Link } from "../card/paint.ts";
import { STYLES } from "../card/styles.ts";
import type { Card } from "../card/types.ts";

export const CARD_W = 1.6, CARD_H = 1;
const R = 0.035;

function outline(w = CARD_W, h = CARD_H, r = R) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

export function flat(w = CARD_W, h = CARD_H, r = R) {
  const g = new THREE.ShapeGeometry(outline(w, h, r), 10), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  return g;
}

// Foil is a diffraction grating: each point sends each colour off at its own
// angle. The hue below comes from the angle between the eye, the light and
// the grating, so it slides as the card (or the phone) moves, as real foil does.
function foilMaterial(rough: number) {
  const mat = new THREE.MeshStandardMaterial({ roughness: rough, metalness: 0 });
  const foil = { value: null as THREE.Texture | null }, gain = { value: 1 }, gilt = { value: 0 };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uFoil: foil, uGain: gain, uGilt: gilt });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vEye; varying vec2 vF;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz - position; vF = uv;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vEye; varying vec2 vF; uniform sampler2D uFoil; uniform float uGain, uGilt;
        vec3 spectrum(float t) { t = fract(t); return clamp(vec3(1.5) - abs(4. * vec3(t) - vec3(3., 2., 1.)), 0., 1.) + vec3(.35, 0., .25) * smoothstep(.12, 0., abs(t - .06)); }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        float foil = texture2D(uFoil, vF).r;
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.5, .52, .55), vec3(.78, .53, .2), uGilt), foil * uGain);`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .24, foil);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, .92, foil);")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        { vec3 e = normalize(vEye); vec2 q = vF * vec2(1.6, 1.);
          float turn = .6 + .5 * sin(q.x * 2.1 + q.y * 1.3);
          vec2 g = vec2(cos(turn), sin(turn)), l = normalize(vec3(-.35, .8, .9)).xy;
          float path = dot(e.xy + l, g) * 2.1 + dot(q, g) * .55;
          vec3 c = spectrum(path) * .8 + spectrum(path * 1.9 + .3) * .16;
          c = mix(vec3(dot(c, vec3(.33))), c, 1.35);
          // gold leaf has one colour, and a sheen that travels across it
          float sheen = pow(.5 + .5 * sin(path * 3.2), 5.);
          c = mix(c, vec3(.62, .42, .16) * .5 + vec3(.75, .6, .32) * sheen * .75, uGilt);
          totalEmissiveRadiance += c * foil * (.62 + .5 * pow(1. - abs(e.z), 1.2)); }`);
  };
  return { mat, foil, gain, gilt };
}

function texture(el: HTMLCanvasElement, srgb: boolean, aniso: number) {
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  return t;
}

export type Side = "front" | "back";

export class CardModel extends THREE.Group {
  private front = foilMaterial(0.9);
  private back = foilMaterial(0.9);
  private side = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  private used: Record<Side, THREE.Texture[]> = { front: [], back: [] };
  private links: Link[] = [];
  readonly thickness = 0.022;

  constructor(private aniso = 8) {
    super();
    const g = flat(), z = this.thickness / 2;
    const f = new THREE.Mesh(g, this.front.mat), b = new THREE.Mesh(g, this.back.mat);
    f.position.z = z; b.position.z = -z; b.rotation.y = Math.PI;
    const e = new THREE.Mesh(new THREE.ExtrudeGeometry(outline(), { depth: this.thickness, bevelEnabled: false, curveSegments: 10 }), [new THREE.MeshBasicMaterial({ visible: false }), this.side]);
    e.position.z = -z;
    this.add(f, b, e);
  }

  // One side at a time is possible, to spread the work over several frames.
  set(card: Card, only?: Side) {
    const style = STYLES[card.style], tone = style.tones[card.tone];
    const put = (side: Side, F: Face) => {
      const m = this[side], used: THREE.Texture[] = [];
      const color = texture(F.color, true, this.aniso), foil = texture(F.foil, false, this.aniso);
      m.mat.map = color; m.foil.value = foil; m.mat.roughness = style.rough;
      m.gain.value = card.style === "prism" ? 0.6 : 1;
      used.push(color, foil);
      m.gilt.value = card.style === "engraved" ? 1 : 0;
      if (side === "back") this.links = F.links;
      m.mat.bumpMap = null;
      if (card.style === "cotton") {
        m.mat.bumpMap = texture(F.press, false, this.aniso);
        m.mat.bumpScale = 2.5;
        used.push(m.mat.bumpMap);
      }
      m.mat.needsUpdate = true;
      this.used[side].forEach((t) => t.dispose());
      this.used[side] = used;
    };
    if (only !== "back") put("front", paintFront(card));
    if (only !== "front") put("back", paintBack(card));
    this.side.color.set(tone.edge);
  }

  // the link printed at the point a ray meets the back of the card, if there is one
  linkAt(ray: THREE.Raycaster): string | null {
    const hit = ray.intersectObject(this.children[1])[0]?.uv;
    if (!hit) return null;
    const x = hit.x * W, y = (1 - hit.y) * H;
    return this.links.find((l) => x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h)?.href ?? null;
  }

  upload(r: THREE.WebGLRenderer) { this.all().forEach((t) => r.initTexture(t)); }
  private all() { return [...this.used.front, ...this.used.back]; }

  dispose() {
    this.all().forEach((t) => t.dispose());
    this.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.front.mat.dispose(); this.back.mat.dispose(); this.side.dispose();
  }
}

export const ASPECT = W / H;
