import jsQR from "jsqr";
import type { Pt } from "./pose.ts";

export type Found = { id: number; text: string; corners: Pt[] } | { id: number; text: null };
onmessage = ({ data: { id, buffer, w, h } }: MessageEvent<{ id: number; buffer: ArrayBuffer; w: number; h: number }>) => {
  const hit = jsQR(new Uint8ClampedArray(buffer), w, h, { inversionAttempts: "dontInvert" });
  const l = hit?.location;
  postMessage((l && hit.data
    ? { id, text: hit.data, corners: [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner] }
    : { id, text: null }) satisfies Found);
};
