import { describe, expect, it } from "vitest";
import { buildStyledQrSvg, QR_PRESETS, type QrStyle } from "./qrRender";

const BASE: QrStyle = {
  dark: "#7c5cff",
  dark2: "#06b6d4",
  useGradient: true,
  light: "#0d111a",
  dots: "dots",
  eyes: "leaf",
  badge: "🚀",
  logoDataUrl: null,
  caption: "SCAN ME",
};

describe("qrRender", () => {
  it("builds a styled SVG with gradient, circular dots, center sticker and caption", () => {
    const svg = buildStyledQrSvg("https://harveycodes.com/claude", "M", BASE);
    expect(svg).toContain("<linearGradient id=\"qr-grad\"");
    expect(svg).toContain("<circle ");
    expect(svg).toContain("🚀");
    expect(svg).toContain("SCAN ME");
  });

  it("renders every preset cleanly without throwing", () => {
    for (const preset of QR_PRESETS) {
      const svg = buildStyledQrSvg("https://harveycodes.com", "M", { ...BASE, ...preset.style, badge: "", caption: "" });
      expect(svg.startsWith("<svg ")).toBe(true);
    }
  });
});
