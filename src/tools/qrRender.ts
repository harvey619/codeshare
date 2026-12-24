import QRCode from "qrcode";

export type QrLevel = "L" | "M" | "Q" | "H";
export type DotStyle = "square" | "rounded" | "dots" | "diamond";
export type EyeStyle = "square" | "rounded" | "leaf";

export type QrStyle = {
  dark: string;
  dark2: string;
  useGradient: boolean;
  light: string;
  dots: DotStyle;
  eyes: EyeStyle;
  badge: string;
  logoDataUrl: string | null;
  caption: string;
};

export type QrPreset = {
  id: string;
  name: string;
  style: Partial<QrStyle>;
};

export const QR_PRESETS: QrPreset[] = [
  { id: "classic", name: "Classic", style: { dark: "#111524", dark2: "#111524", useGradient: false, light: "#ffffff", dots: "square", eyes: "square" } },
  { id: "cyber", name: "Cyber Neon", style: { dark: "#7c5cff", dark2: "#06b6d4", useGradient: true, light: "#0d111a", dots: "rounded", eyes: "rounded" } },
  { id: "sunset", name: "Sunset Pop", style: { dark: "#e11d48", dark2: "#f59e0b", useGradient: true, light: "#fffbeb", dots: "dots", eyes: "leaf" } },
  { id: "mint", name: "Ocean Mint", style: { dark: "#4338ca", dark2: "#059669", useGradient: true, light: "#f0fdfa", dots: "rounded", eyes: "rounded" } },
  { id: "candy", name: "Candy Berry", style: { dark: "#db2777", dark2: "#7c3aed", useGradient: true, light: "#fdf2f8", dots: "diamond", eyes: "leaf" } },
  { id: "gold", name: "Obsidian Gold", style: { dark: "#fbbf24", dark2: "#f97316", useGradient: true, light: "#141210", dots: "rounded", eyes: "rounded" } },
];

export const STICKERS = ["", "🚀", "⚡", "🐍", "🎓", "🔥", "💻", "🎨", "❤️"];

function escXml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function isFinderCell(r: number, c: number, size: number): boolean {
  const inTopLeft = r < 7 && c < 7;
  const inTopRight = r < 7 && c >= size - 7;
  const inBottomLeft = r >= size - 7 && c < 7;
  return inTopLeft || inTopRight || inBottomLeft;
}

function renderEye(x: number, y: number, eye: EyeStyle, fill: string, bg: string): string {
  if (eye === "square") {
    return [
      `<rect x="${x}" y="${y}" width="7" height="7" fill="${fill}"/>`,
      `<rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="${bg}"/>`,
      `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="${fill}"/>`,
    ].join("");
  }
  if (eye === "rounded") {
    return [
      `<rect x="${x}" y="${y}" width="7" height="7" rx="1.8" fill="${fill}"/>`,
      `<rect x="${x + 1}" y="${y + 1}" width="5" height="5" rx="1.1" fill="${bg}"/>`,
      `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="0.9" fill="${fill}"/>`,
    ].join("");
  }
  // Leaf: asymmetric rounded corners (sharp bottom-right, rounded other 3)
  const leafPath = (ox: number, oy: number, w: number, r: number) =>
    `M${ox + r},${oy} H${ox + w - r} Q${ox + w},${oy} ${ox + w},${oy + r} V${oy + w} H${ox + r} Q${ox},${oy + w} ${ox},${oy + w - r} V${oy + r} Q${ox},${oy} ${ox + r},${oy} Z`;
  return [
    `<path d="${leafPath(x, y, 7, 2.2)}" fill="${fill}"/>`,
    `<path d="${leafPath(x + 1, y + 1, 5, 1.4)}" fill="${bg}"/>`,
    `<path d="${leafPath(x + 2, y + 2, 3, 1.0)}" fill="${fill}"/>`,
  ].join("");
}

/** Builds a clean, scannable, styled SVG string for the given QR payload. */
export function buildStyledQrSvg(payload: string, level: QrLevel, style: QrStyle): string {
  const hasCenter = Boolean(style.logoDataUrl || style.badge.trim());
  const effectiveLevel: QrLevel = hasCenter ? "H" : level;
  const qr = QRCode.create(payload, { errorCorrectionLevel: effectiveLevel });
  const size = qr.modules.size;
  const margin = 3;
  const totalW = size + margin * 2;
  const caption = style.caption.trim();
  const extraBottom = caption ? 5.2 : 0;
  const totalH = totalW + extraBottom;

  const fillRef = style.useGradient ? "url(#qr-grad)" : style.dark;
  const centerIdx = (size - 1) / 2;
  // Center badge radius kept <= 18% of QR width so H-level error correction always scans.
  const clearRadius = hasCenter ? Math.max(2.6, size * 0.145) : 0;

  const shapes: string[] = [];

  // 3 Finder Eyes
  shapes.push(renderEye(margin, margin, style.eyes, fillRef, style.light));
  shapes.push(renderEye(margin + size - 7, margin, style.eyes, fillRef, style.light));
  shapes.push(renderEye(margin, margin + size - 7, style.eyes, fillRef, style.light));

  // Data Modules
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (isFinderCell(r, c, size)) continue;
      if (!qr.modules.get(r, c)) continue;
      if (hasCenter && Math.abs(r - centerIdx) < clearRadius && Math.abs(c - centerIdx) < clearRadius) continue;

      const x = margin + c;
      const y = margin + r;
      if (style.dots === "square") {
        shapes.push(`<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${fillRef}"/>`);
      } else if (style.dots === "rounded") {
        shapes.push(`<rect x="${x + 0.06}" y="${y + 0.06}" width="0.88" height="0.88" rx="0.28" fill="${fillRef}"/>`);
      } else if (style.dots === "dots") {
        shapes.push(`<circle cx="${x + 0.5}" cy="${y + 0.5}" r="0.44" fill="${fillRef}"/>`);
      } else {
        // diamond
        shapes.push(`<polygon points="${x + 0.5},${y + 0.04} ${x + 0.96},${y + 0.5} ${x + 0.5},${y + 0.96} ${x + 0.04},${y + 0.5}" fill="${fillRef}"/>`);
      }
    }
  }

  // Optional Center Sticker / Logo Badge
  let centerMarkup = "";
  if (hasCenter) {
    const cx = totalW / 2;
    const cy = totalW / 2;
    const box = clearRadius * 2;
    const bx = cx - box / 2;
    const by = cy - box / 2;
    const bgPlate = `<rect x="${bx - 0.35}" y="${by - 0.35}" width="${box + 0.7}" height="${box + 0.7}" rx="${box * 0.28}" fill="${style.light}"/>`;
    if (style.logoDataUrl) {
      centerMarkup = `${bgPlate}<clipPath id="qr-logo-clip"><rect x="${bx + 0.25}" y="${by + 0.25}" width="${box - 0.5}" height="${box - 0.5}" rx="${box * 0.22}"/></clipPath><image href="${escXml(style.logoDataUrl)}" x="${bx + 0.25}" y="${by + 0.25}" width="${box - 0.5}" height="${box - 0.5}" preserveAspectRatio="xMidYMid slice" clip-path="url(#qr-logo-clip)"/>`;
    } else {
      const label = style.badge.trim().slice(0, 4);
      const fontSize = label.length <= 2 ? box * 0.66 : box * 0.38;
      centerMarkup = `${bgPlate}<text x="${cx}" y="${cy + fontSize * 0.08}" text-anchor="middle" dominant-baseline="central" font-size="${fontSize.toFixed(2)}" font-weight="800" font-family="system-ui, -apple-system, 'Apple Color Emoji', 'Segoe UI Emoji', sans-serif" fill="${fillRef}">${escXml(label)}</text>`;
    }
  }

  // Optional Fun Caption Banner at bottom
  let captionMarkup = "";
  if (caption) {
    const pillW = Math.min(totalW - 4, Math.max(12, caption.length * 1.45 + 4));
    const pillH = 3.4;
    const px = (totalW - pillW) / 2;
    const py = totalW + 0.6;
    captionMarkup = [
      `<rect x="${px.toFixed(2)}" y="${py.toFixed(2)}" width="${pillW.toFixed(2)}" height="${pillH}" rx="1.7" fill="${fillRef}"/>`,
      `<text x="${(totalW / 2).toFixed(2)}" y="${(py + pillH / 2 + 0.08).toFixed(2)}" text-anchor="middle" dominant-baseline="central" font-size="1.9" font-weight="800" letter-spacing="0.12" font-family="'Plus Jakarta Sans', system-ui, sans-serif" fill="${style.light}">${escXml(caption.toUpperCase())}</text>`,
    ].join("");
  }

  const defs = style.useGradient
    ? `<defs><linearGradient id="qr-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${escXml(style.dark)}"/><stop offset="100%" stop-color="${escXml(style.dark2)}"/></linearGradient></defs>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" shape-rendering="geometricPrecision">${defs}<rect width="${totalW}" height="${totalH}" rx="2.4" fill="${escXml(style.light)}"/>${shapes.join("")}${centerMarkup}${captionMarkup}</svg>`;
}
