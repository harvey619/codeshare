/**
 * Fast, pure image-processing helpers for Background Remover quality & interactive touch-ups.
 * All operations run in O(N) time on typed arrays so they stay snappy on full-res photos.
 */

/** Fast separable box blur on a Float32Array (horizontal + vertical passes). */
function boxBlur(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  if (radius <= 0) return src.slice();
  const tmp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);
  const w = width;
  const h = height;

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(radius, w - 1); x++) {
      sum += src[row + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / count;
      const remove = x - radius;
      const add = x + radius + 1;
      if (remove >= 0) {
        sum -= src[row + remove];
        count--;
      }
      if (add < w) {
        sum += src[row + add];
        count++;
      }
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(radius, h - 1); y++) {
      sum += tmp[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum / count;
      const remove = y - radius;
      const add = y + radius + 1;
      if (remove >= 0) {
        sum -= tmp[remove * w + x];
        count--;
      }
      if (add < h) {
        sum += tmp[add * w + x];
        count++;
      }
    }
  }
  return dst;
}

/**
 * Edge-preserving Guided Filter: snaps a soft upscaled AI alpha mask tightly onto the
 * sharp edges of the full-resolution source image (hair, clothing, objects).
 */
export function guidedRefineMask(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number,
  radius = 4,
  eps = 0.0025,
): Uint8Array {
  const n = width * height;
  const I = new Float32Array(n);
  const p = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    I[i] = (0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]) / 255;
    p[i] = mask[i] / 255;
  }

  const meanI = boxBlur(I, width, height, radius);
  const meanP = boxBlur(p, width, height, radius);

  const II = new Float32Array(n);
  const Ip = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    II[i] = I[i] * I[i];
    Ip[i] = I[i] * p[i];
  }
  const corrI = boxBlur(II, width, height, radius);
  const corrIp = boxBlur(Ip, width, height, radius);

  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const varI = Math.max(0, corrI[i] - meanI[i] * meanI[i]);
    const covIp = corrIp[i] - meanI[i] * meanP[i];
    a[i] = covIp / (varI + eps);
    b[i] = meanP[i] - a[i] * meanI[i];
  }

  const meanA = boxBlur(a, width, height, radius);
  const meanB = boxBlur(b, width, height, radius);

  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    // Only snap near edges where the AI mask is uncertain, keeping solid interiors & background clean.
    const raw = p[i];
    const guided = Math.min(1, Math.max(0, meanA[i] * I[i] + meanB[i]));
    let blended = raw > 0.96 || raw < 0.04 ? raw : guided;
    // Gentle S-curve contrast cleanup to suppress faint <4% background haze.
    if (blended < 0.03) blended = 0;
    else if (blended > 0.97) blended = 1;
    out[i] = Math.round(blended * 255);
  }
  return out;
}

/**
 * Removes background colour fringe/halo on semi-transparent edge pixels by pulling
 * clean foreground RGB from nearby opaque foreground pixels.
 */
export function compositeCutout(
  orig: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number,
  decontaminate: boolean,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(orig);
  const n = width * height;
  for (let i = 0; i < n; i++) out[i * 4 + 3] = mask[i];
  if (!decontaminate) return out;

  const offsets = [
    [-2, 0], [2, 0], [0, -2], [0, 2],
    [-2, -2], [2, -2], [-2, 2], [2, 2],
    [-4, 0], [4, 0], [0, -4], [0, 4],
  ];

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const alpha = mask[idx];
      // Only decontaminate semi-transparent fringe pixels.
      if (alpha === 0 || alpha >= 240) continue;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let wSum = 0;
      for (const [dx, dy] of offsets) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        const na = mask[nIdx];
        if (na < 225) continue;
        const nj = nIdx * 4;
        rSum += orig[nj] * na;
        gSum += orig[nj + 1] * na;
        bSum += orig[nj + 2] * na;
        wSum += na;
      }
      if (wSum > 0) {
        const j = idx * 4;
        // Stronger decontamination on thinner edge pixels.
        const blend = Math.min(0.85, (240 - alpha) / 240);
        const fr = rSum / wSum;
        const fg = gSum / wSum;
        const fb = bSum / wSum;
        out[j] = Math.round(orig[j] * (1 - blend) + fr * blend);
        out[j + 1] = Math.round(orig[j + 1] * (1 - blend) + fg * blend);
        out[j + 2] = Math.round(orig[j + 2] * (1 - blend) + fb * blend);
      }
    }
  }
  return out;
}

/**
 * Paints an Eraser (target=0) or Recover (target=255) brush stroke along a line segment
 * directly into the mask array. Supports soft feathered brushes and crisp hard brushes.
 */
export function paintMaskStroke(
  mask: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number,
  mode: "erase" | "recover",
  soft: boolean,
) {
  const target = mode === "erase" ? 0 : 255;
  const r = Math.max(1, radius);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const step = Math.max(1, r * 0.25);
  const steps = Math.max(1, Math.ceil(dist / step));
  const r2 = r * r;

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = x0 + dx * t;
    const cy = y0 + dy * t;
    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(width - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(height - 1, Math.ceil(cy + r));

    for (let y = minY; y <= maxY; y++) {
      const row = y * width;
      const oy = y - cy;
      const oy2 = oy * oy;
      for (let x = minX; x <= maxX; x++) {
        const ox = x - cx;
        const d2 = ox * ox + oy2;
        if (d2 > r2) continue;
        const idx = row + x;
        if (!soft) {
          mask[idx] = target;
        } else {
          const norm = Math.sqrt(d2) / r;
          // Smooth falloff: full strength in inner 55%, feathered outer rim.
          const strength = norm <= 0.55 ? 1 : Math.pow(1 - (norm - 0.55) / 0.45, 1.6);
          if (mode === "erase") {
            mask[idx] = Math.min(mask[idx], Math.round(mask[idx] * (1 - strength)));
          } else {
            mask[idx] = Math.max(mask[idx], Math.round(mask[idx] + (255 - mask[idx]) * strength));
          }
        }
      }
    }
  }
}
