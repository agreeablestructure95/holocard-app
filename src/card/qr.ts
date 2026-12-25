import qrcode from "qrcode-generator";
import { BASE, pack, toDigits } from "./codec.ts";
import type { Card } from "./types.ts";

export type Matrix = { size: number; dark: (row: number, col: number) => boolean };

// The address in byte mode, then the card in numeric mode.
export function qrMatrix(card: Card): Matrix {
  const digits = toDigits(pack(card));
  for (const level of ["M", "L"] as const) {
    try {
      const q = qrcode(0, level);
      q.addData(`${BASE}#`, "Byte");
      q.addData(digits, "Numeric");
      q.make();
      if (level === "M" && q.getModuleCount() > 45) continue; // big cards trade error correction for larger squares
      return { size: q.getModuleCount(), dark: (r, c) => q.isDark(r, c) };
    } catch { /* too much for this level */ }
  }
  throw new Error("This card has too much text for a QR code. Shorten the note or remove a link.");
}
