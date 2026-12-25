export const FIELDS = ["name", "role", "org", "phone", "email", "web", "linkedin", "github", "x", "instagram", "note"] as const;
export type Field = (typeof FIELDS)[number];
export const LIMITS: Record<Field, number> = {
  name: 48, role: 56, org: 48, phone: 24, email: 64, web: 80, linkedin: 64, github: 40, x: 24, instagram: 32, note: 120,
};
export const STYLE_IDS = ["cotton", "foil", "prism", "index", "engraved"] as const; // links store the position, so only ever add to the end
export type StyleId = (typeof STYLE_IDS)[number];
export const SHELF: readonly StyleId[] = ["engraved", "cotton", "foil", "index", "prism"]; // the order they are offered in

export type Card = Record<Field, string> & {
  style: StyleId;
  tone: number; // which of the style's three stocks
  photo?: string; // small image as a data URL; never in the QR code
  live?: string; // the code of a live card, whose link always shows the latest version
};

export const EMPTY: Card = {
  name: "", role: "", org: "", phone: "", email: "", web: "", linkedin: "", github: "", x: "", instagram: "", note: "",
  style: "engraved", tone: 0,
};

export const SAMPLE: Card = {
  ...EMPTY, name: "Mira Kapoor", role: "Structural engineer", org: "Longspan Studio", phone: "+91 98450 00000",
  email: "mira@longspan.example", web: "longspan.example", linkedin: "mira-kapoor", note: "Bridges, mostly.",
};
