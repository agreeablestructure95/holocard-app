import type { StyleId } from "./types.ts";

export type Tone = { name: string; stock: string; ink: string; edge: string; swatch: string };
export type Style = { id: StyleId; name: string; about: string; tones: [Tone, Tone, Tone]; rough: number };

export const STYLES: Record<StyleId, Style> = {
  engraved: {
    id: "engraved", name: "Engraved", about: "Laid paper, Baskerville, gilt rules", rough: 0.9,
    tones: [
      { name: "Ivory", stock: "#f3ecdb", ink: "#1d1a19", edge: "#b8934a", swatch: "#f3ecdb" },
      { name: "Burgundy", stock: "#4a121c", ink: "#f0e3c8", edge: "#b8934a", swatch: "#5c1723" },
      { name: "Navy", stock: "#14213d", ink: "#ece4d0", edge: "#b8934a", swatch: "#1a2b50" },
    ],
  },
  foil: {
    id: "foil", name: "Deco foil", about: "Dyed board, holographic foil lettering", rough: 0.78,
    tones: [
      { name: "Bottle green", stock: "#123b32", ink: "#d9e8e2", edge: "#0c2a24", swatch: "#123b32" },
      { name: "Plum", stock: "#45203f", ink: "#efdcea", edge: "#31162d", swatch: "#45203f" },
      { name: "Ink blue", stock: "#1a2f5c", ink: "#dbe3f5", edge: "#122143", swatch: "#1a2f5c" },
    ],
  },
  cotton: {
    id: "cotton", name: "Letterpress", about: "Thick cotton paper, pressed type, painted edges", rough: 0.95,
    tones: [
      { name: "Cobalt edge", stock: "#f3f4f3", ink: "#1f3fae", edge: "#1f3fae", swatch: "#1f3fae" },
      { name: "Cherry edge", stock: "#f4f3f2", ink: "#a3172e", edge: "#c21f3a", swatch: "#c21f3a" },
      { name: "Moss edge", stock: "#f2f4f0", ink: "#3c5524", edge: "#5d7f35", swatch: "#5d7f35" },
    ],
  },
  prism: {
    id: "prism", name: "Prism", about: "Mirror board, interference pattern drawn from your name", rough: 0.85,
    tones: [
      { name: "Silver", stock: "#c9ccd2", ink: "#15161a", edge: "#9da1a9", swatch: "#c9ccd2" },
      { name: "Rose", stock: "#e0b9b3", ink: "#2a1214", edge: "#b98a83", swatch: "#e0b9b3" },
      { name: "Gold", stock: "#d9bf82", ink: "#241a05", edge: "#a98e4d", swatch: "#d9bf82" },
    ],
  },
  index: {
    id: "index", name: "Index card", about: "Ruled card and a typewriter", rough: 0.92,
    tones: [
      { name: "White", stock: "#fbfbf8", ink: "#24262b", edge: "#dcdcd6", swatch: "#fbfbf8" },
      { name: "Canary", stock: "#f8e88c", ink: "#24262b", edge: "#d8c764", swatch: "#f8e88c" },
      { name: "Pink", stock: "#f6bfcf", ink: "#24262b", edge: "#d79bad", swatch: "#f6bfcf" },
    ],
  },
};
