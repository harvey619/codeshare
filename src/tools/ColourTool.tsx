import { useRef, useState } from "react";
import { contrast, fromHsl, parseHex, shades, toHex, toHsl, type RGB } from "./lib";
import { CopyButton } from "./shared";

type EyeDropperCtor = new () => { open(): Promise<{ sRGBHex: string }> };
const eyeDropper = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;

function HexInput({ value, onChange, label }: { value: string; onChange: (hex: string) => void; label: string }) {
  const [draft, setDraft] = useState(value);
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setDraft(value);
  }
  return (
    <span className="hex">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label} colour picker`} />
      <input
        className="code-input"
        value={draft}
        aria-label={`${label} hex`}
        spellCheck={false}
        onChange={(e) => {
          setDraft(e.target.value);
          const rgb = parseHex(e.target.value);
          if (rgb) onChange(toHex(rgb));
        }}
      />
    </span>
  );
}

const grade = (ratio: number, large: boolean) => (ratio >= (large ? 4.5 : 7) ? "AAA" : ratio >= (large ? 3 : 4.5) ? "AA" : "Fail");

/** Shift text lightness toward black or white until WCAG AA (4.5:1) is reached. */
function suggestAccessibleText(fg: RGB, bg: RGB): string {
  const hsl = toHsl(fg);
  const darkBg = contrast({ r: 255, g: 255, b: 255 }, bg) > contrast({ r: 0, g: 0, b: 0 }, bg);
  for (let step = 0; step <= 100; step += 2) {
    const l = darkBg ? Math.min(100, hsl.l + step) : Math.max(0, hsl.l - step);
    const cand = fromHsl(hsl.h, hsl.s, l);
    if (contrast(cand, bg) >= 4.5) return toHex(cand);
  }
  return darkBg ? "#ffffff" : "#111111";
}

/** Extract up to 6 distinct dominant colours from an uploaded image via 32×32 canvas quantization. */
async function extractImagePalette(file: File): Promise<string[]> {
  const bitmap = await createImageBitmap(file);
  const size = 40;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, size, size);
  bitmap.close();
  const data = ctx.getImageData(0, 0, size, size).data;
  const buckets = new Map<string, { r: number; g: number; b: number; n: number }>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const key = `${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`;
    const b = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
    b.r += data[i];
    b.g += data[i + 1];
    b.b += data[i + 2];
    b.n++;
    buckets.set(key, b);
  }
  const sorted = [...buckets.values()].sort((a, b) => b.n - a.n);
  const picked: RGB[] = [];
  for (const b of sorted) {
    const c = { r: Math.round(b.r / b.n), g: Math.round(b.g / b.n), b: Math.round(b.b / b.n) };
    if (picked.every((p) => Math.hypot(p.r - c.r, p.g - c.g, p.b - c.b) > 42)) {
      picked.push(c);
      if (picked.length === 6) break;
    }
  }
  return picked.map(toHex);
}

export default function ColourTool() {
  const [hex, setHex] = useState("#7c5cff");
  const [fg, setFg] = useState("#1c1e24");
  const [bg, setBg] = useState("#ffffff");
  const [imgColours, setImgColours] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const rgb = parseHex(hex)!;
  const hsl = toHsl(rgb);
  const shadeList = shades(rgb);
  const cssVars = shadeList.map((c, i) => `  --brand-${(i + 1) * 100}: ${c};`).join("\n");
  const values: [string, string][] = [
    ["HEX", hex],
    ["RGB", `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`],
    ["HSL", `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`],
  ];
  const harmony: [string, number[]][] = [["Complementary", [180]], ["Analogous", [-30, 30]], ["Triadic", [120, 240]]];
  const fgRgb = parseHex(fg)!;
  const bgRgb = parseHex(bg)!;
  const ratio = contrast(fgRgb, bgRgb);

  async function pick() {
    try {
      setHex((await new eyeDropper!().open()).sRGBHex);
    } catch {
      // cancelled
    }
  }

  async function fromImage(file: File | undefined) {
    if (!file || !file.type.startsWith("image/")) return;
    const cols = await extractImagePalette(file);
    setImgColours(cols);
    if (cols[0]) setHex(cols[0]);
  }

  return (
    <div className="stack">
      <section className="card">
        <h2>Pick a colour</h2>
        <div className="colour-top">
          <div className="swatch-big" style={{ background: hex }} />
          <div className="stack">
            <div className="json-bar">
              <HexInput value={hex} onChange={setHex} label="Colour" />
              {eyeDropper && <button className="btn" onClick={pick}>Pick from screen</button>}
              <button className="btn small" onClick={() => setFg(hex)}>Use as text</button>
              <button className="btn small" onClick={() => setBg(hex)}>Use as background</button>
            </div>
            <table className="grid-table">
              <tbody>
                {values.map(([k, v]) => (
                  <tr key={k}><th>{k}</th><td><code>{v}</code></td><td><CopyButton text={v} /></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section
        className={`card${dragging ? " drop-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); fromImage(e.dataTransfer.files[0]); }}
      >
        <div className="field-head">
          <h2>Palette</h2>
          <div className="json-bar">
            <CopyButton text={`:root {\n${cssVars}\n}`} label="Copy CSS vars" />
            <button className="btn small" onClick={() => fileInput.current?.click()}>From image</button>
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => { fromImage(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        </div>
        <p className="side-note">Click any swatch to copy it, or drop an image onto this card to extract its colours.</p>
        {imgColours.length > 0 && <Row label="From image" colours={imgColours} onSelect={setHex} />}
        <Row label="Shades" colours={shadeList} onSelect={setHex} />
        {harmony.map(([label, turns]) => (
          <Row key={label} label={label} colours={[hex, ...turns.map((t) => toHex(fromHsl(hsl.h + t, hsl.s, hsl.l)))]} onSelect={setHex} />
        ))}
      </section>

      <section className="card">
        <h2>Contrast checker</h2>
        <div className="json-bar">
          <label>Text <HexInput value={fg} onChange={setFg} label="Text" /></label>
          <label>Background <HexInput value={bg} onChange={setBg} label="Background" /></label>
          <button className="btn small" onClick={() => (setFg(bg), setBg(fg))}>⇄ Swap</button>
          {ratio < 4.5 && (
            <button className="btn small primary" onClick={() => setFg(suggestAccessibleText(fgRgb, bgRgb))}>
              Fix contrast →
            </button>
          )}
        </div>
        <div className="contrast-demo" style={{ color: fg, background: bg }}>
          <strong>Large heading text</strong>
          <span>Normal body text looks like this.</span>
        </div>
        <div className="json-bar" role="status">
          <span className="ratio">{ratio.toFixed(2)} : 1</span>
          <span className={`badge ${grade(ratio, false)}`}>Normal text: {grade(ratio, false)}</span>
          <span className={`badge ${grade(ratio, true)}`}>Large text: {grade(ratio, true)}</span>
        </div>
        <p className="side-note">WCAG asks for at least 4.5 : 1 for normal text and 3 : 1 for large text (AA).</p>
      </section>
    </div>
  );
}

function Row({ label, colours, onSelect }: { label: string; colours: string[]; onSelect?: (hex: string) => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="palette-row">
      <span className="palette-label">{label}</span>
      <div className="palette">
        {colours.map((c, i) => (
          <button
            key={i}
            style={{ background: c, color: contrast(parseHex(c)!, { r: 255, g: 255, b: 255 }) > 3 ? "#fff" : "#111" }}
            title={`Copy ${c}`}
            onClick={async () => {
              await navigator.clipboard.writeText(c);
              onSelect?.(c);
              setCopied(c);
              setTimeout(() => setCopied(null), 1000);
            }}
          >
            {copied === c ? "✓" : c}
          </button>
        ))}
      </div>
    </div>
  );
}
