import { describe, expect, it } from "vitest";
import { compositeCutout, guidedRefineMask, paintMaskStroke } from "./bgRefine";

describe("bgRefine", () => {
  it("guidedRefineMask preserves solid interior and clears background haze", () => {
    const w = 12;
    const h = 12;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const fg = x >= 4 && x <= 7 && y >= 4 && y <= 7;
        rgba[i * 4] = fg ? 240 : 15;
        rgba[i * 4 + 1] = fg ? 40 : 15;
        rgba[i * 4 + 2] = fg ? 40 : 15;
        rgba[i * 4 + 3] = 255;
        mask[i] = fg ? 255 : 4; // slight haze in background
      }
    }
    const refined = guidedRefineMask(rgba, mask, w, h, 2);
    expect(refined[0]).toBe(0);
    expect(refined[5 * w + 5]).toBe(255);
  });

  it("paintMaskStroke erases and recovers pixels cleanly", () => {
    const w = 20;
    const h = 20;
    const mask = new Uint8Array(w * h).fill(255);
    paintMaskStroke(mask, w, h, 10, 10, 10, 10, 4, "erase", false);
    expect(mask[10 * w + 10]).toBe(0);
    expect(mask[0]).toBe(255);

    paintMaskStroke(mask, w, h, 10, 10, 10, 10, 4, "recover", false);
    expect(mask[10 * w + 10]).toBe(255);
  });

  it("compositeCutout decontaminates semi-transparent edge pixels toward nearby foreground", () => {
    const w = 8;
    const h = 8;
    const orig = new Uint8ClampedArray(w * h * 4);
    const mask = new Uint8Array(w * h);
    // Solid red foreground at x <= 3, semi-transparent white-fringed pixel at (4, 4)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const j = i * 4;
        if (x <= 3) {
          orig[j] = 220;
          orig[j + 1] = 20;
          orig[j + 2] = 20;
          orig[j + 3] = 255;
          mask[i] = 255;
        } else if (x === 4 && y === 4) {
          orig[j] = 250;
          orig[j + 1] = 250;
          orig[j + 2] = 250;
          orig[j + 3] = 255;
          mask[i] = 100;
        }
      }
    }
    const out = compositeCutout(orig, mask, w, h, true);
    const idx = (4 * w + 4) * 4;
    expect(out[idx + 3]).toBe(100);
    // Green & blue channels drop sharply toward the nearby red foreground (20), removing white fringe.
    expect(out[idx + 1]).toBeLessThan(150);
    expect(out[idx + 2]).toBeLessThan(150);
  });
});
