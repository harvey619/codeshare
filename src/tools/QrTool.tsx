import { useEffect, useMemo, useRef, useState } from "react";
import { buildStyledQrSvg, QR_PRESETS, STICKERS, type DotStyle, type EyeStyle, type QrLevel, type QrStyle } from "./qrRender";
import { canvasBlob, copyImageBlob } from "./util";

type Mode = "text" | "wifi";
type Security = "WPA" | "WEP" | "nopass";

function download(href: string, name: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
}

const escWifi = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");

const DEFAULT_STYLE: QrStyle = {
  dark: "#7c5cff",
  dark2: "#06b6d4",
  useGradient: true,
  light: "#0d111a",
  dots: "rounded",
  eyes: "rounded",
  badge: "",
  logoDataUrl: null,
  caption: "",
};

async function svgToPngBlob(svg: string, size = 1024): Promise<Blob> {
  const match = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const vw = match ? Number(match[1]) : 1;
  const vh = match ? Number(match[2]) : 1;
  const width = size;
  const height = Math.round((size * vh) / vw);

  const img = new Image();
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error("Could not render QR PNG"));
    img.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, width, height);
  return canvasBlob(canvas, "image/png");
}

export default function QrTool() {
  const logoInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>("text");
  const [text, setText] = useState(location.origin);
  const [ssid, setSsid] = useState("");
  const [wifiPass, setWifiPass] = useState("");
  const [wifiSec, setWifiSec] = useState<Security>("WPA");
  const [level, setLevel] = useState<QrLevel>("M");
  const [style, setStyle] = useState<QrStyle>(DEFAULT_STYLE);
  const [copied, setCopied] = useState(false);
  const [projecting, setProjecting] = useState(false);

  const payload =
    mode === "text"
      ? text
      : ssid.trim()
        ? `WIFI:T:${wifiSec};S:${escWifi(ssid.trim())};P:${wifiSec === "nopass" ? "" : escWifi(wifiPass)};;`
        : "";

  const { svg, error } = useMemo(() => {
    if (!payload) return { svg: null, error: null };
    try {
      return { svg: buildStyledQrSvg(payload, level, style), error: null };
    } catch {
      return { svg: null, error: "Too much text for one QR code." };
    }
  }, [payload, level, style]);

  useEffect(() => {
    if (!projecting) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setProjecting(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [projecting]);

  const svgUrl = svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null;
  const patch = (next: Partial<QrStyle>) => setStyle((s) => ({ ...s, ...next }));

  async function downloadPng() {
    if (!svg) return;
    const blob = await svgToPngBlob(svg, 1024);
    const url = URL.createObjectURL(blob);
    download(url, "qr-code.png");
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyPng() {
    if (!svg) return;
    const blob = await svgToPngBlob(svg, 1024);
    if (await copyImageBlob(blob)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }

  function loadLogo(file: File | undefined) {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") patch({ logoDataUrl: reader.result, badge: "" });
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="qr">
      <div className="qr-form">
        <div className="seg" role="group" aria-label="QR type">
          <button className={mode === "text" ? "active" : ""} aria-pressed={mode === "text"} onClick={() => setMode("text")}>Link or text</button>
          <button className={mode === "wifi" ? "active" : ""} aria-pressed={mode === "wifi"} onClick={() => setMode("wifi")}>Wi-Fi network</button>
        </div>

        {mode === "text" ? (
          <>
            <label htmlFor="qr-text">Link or text</label>
            <textarea id="qr-text" value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus />
          </>
        ) : (
          <>
            <label htmlFor="qr-ssid">Network name (SSID)</label>
            <input id="qr-ssid" className="code-input" value={ssid} onChange={(e) => setSsid(e.target.value)} placeholder="Classroom-WiFi" />
            <label htmlFor="qr-sec">Security</label>
            <select id="qr-sec" value={wifiSec} onChange={(e) => setWifiSec(e.target.value as Security)}>
              <option value="WPA">WPA / WPA2 / WPA3</option>
              <option value="WEP">WEP</option>
              <option value="nopass">Open (no password)</option>
            </select>
            {wifiSec !== "nopass" && (
              <>
                <label htmlFor="qr-pass">Password</label>
                <input id="qr-pass" className="code-input" value={wifiPass} onChange={(e) => setWifiPass(e.target.value)} placeholder="Password" />
              </>
            )}
          </>
        )}

        <label>Fun style presets</label>
        <div className="qr-presets" role="group" aria-label="QR style presets">
          {QR_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="qr-preset"
              onClick={() => patch(p.style)}
            >
              <span
                className="qr-preset-swatch"
                style={{
                  background: p.style.useGradient
                    ? `linear-gradient(135deg, ${p.style.dark}, ${p.style.dark2})`
                    : p.style.dark,
                  borderColor: p.style.light,
                }}
                aria-hidden="true"
              />
              {p.name}
            </button>
          ))}
        </div>

        <div className="json-bar">
          <span>Dots</span>
          <div className="seg" role="group" aria-label="Dot shape">
            {([["square", "Square"], ["rounded", "Rounded"], ["dots", "Dots"], ["diamond", "Diamond"]] as [DotStyle, string][]).map(([id, lbl]) => (
              <button key={id} className={style.dots === id ? "active" : ""} aria-pressed={style.dots === id} onClick={() => patch({ dots: id })}>{lbl}</button>
            ))}
          </div>
          <span>Eyes</span>
          <div className="seg" role="group" aria-label="Corner eye style">
            {([["square", "Square"], ["rounded", "Rounded"], ["leaf", "Leaf"]] as [EyeStyle, string][]).map(([id, lbl]) => (
              <button key={id} className={style.eyes === id ? "active" : ""} aria-pressed={style.eyes === id} onClick={() => patch({ eyes: id })}>{lbl}</button>
            ))}
          </div>
        </div>

        <div className="json-bar">
          <label>Colour 1 <input type="color" value={style.dark} onChange={(e) => patch({ dark: e.target.value })} aria-label="QR foreground colour" /></label>
          <label>
            <input type="checkbox" checked={style.useGradient} onChange={(e) => patch({ useGradient: e.target.checked })} /> Gradient
          </label>
          {style.useGradient && (
            <label>Colour 2 <input type="color" value={style.dark2} onChange={(e) => patch({ dark2: e.target.value })} aria-label="QR gradient end colour" /></label>
          )}
          <label>Background <input type="color" value={style.light} onChange={(e) => patch({ light: e.target.value })} aria-label="QR background colour" /></label>
        </div>

        <label>Center sticker or logo</label>
        <div className="json-bar">
          <div className="qr-stickers" role="group" aria-label="Center sticker">
            {STICKERS.map((s) => (
              <button
                key={s || "none"}
                type="button"
                className={`btn small${!style.logoDataUrl && style.badge === s ? " primary" : ""}`}
                onClick={() => patch({ badge: s, logoDataUrl: null })}
                title={s ? `Use ${s}` : "No sticker"}
              >
                {s || "None"}
              </button>
            ))}
          </div>
          <input
            className="code-input qr-badge-input"
            value={style.badge}
            maxLength={4}
            placeholder="Custom"
            aria-label="Custom center emoji or letters"
            onChange={(e) => patch({ badge: e.target.value, logoDataUrl: null })}
          />
          <button type="button" className="btn small" onClick={() => logoInput.current?.click()}>
            {style.logoDataUrl ? "Change logo" : "Upload logo"}
          </button>
          {style.logoDataUrl && (
            <button type="button" className="btn small" onClick={() => patch({ logoDataUrl: null })}>Clear logo</button>
          )}
          <input ref={logoInput} type="file" accept="image/*" hidden onChange={(e) => { loadLogo(e.target.files?.[0]); e.target.value = ""; }} />
        </div>

        <div className="json-bar">
          <label className="qr-caption-field">
            Frame caption
            <input
              className="code-input"
              value={style.caption}
              maxLength={24}
              placeholder="e.g. SCAN ME"
              aria-label="Frame caption"
              onChange={(e) => patch({ caption: e.target.value })}
            />
          </label>
          <label htmlFor="qr-level">
            Correction
            <select id="qr-level" value={level} onChange={(e) => setLevel(e.target.value as QrLevel)}>
              <option value="L">Low</option>
              <option value="M">Medium</option>
              <option value="Q">High</option>
              <option value="H">Highest</option>
            </select>
          </label>
        </div>

        {payload && error && <p className="side-note error">{error}</p>}
        <div className="qr-actions">
          <button className="btn primary" disabled={!svg} onClick={downloadPng}>Download PNG</button>
          <button className="btn" disabled={!svgUrl} onClick={() => svgUrl && download(svgUrl, "qr-code.svg")}>Download SVG</button>
          <button className="btn" disabled={!svg} onClick={copyPng}>{copied ? "Copied ✓" : "Copy PNG"}</button>
          <button className="btn" disabled={!svgUrl} onClick={() => setProjecting(true)}>Fullscreen</button>
        </div>
      </div>

      <div className="qr-preview" style={{ background: style.light }}>
        {svgUrl ? <img src={svgUrl} alt="QR code preview" /> : <p className="side-note">{mode === "wifi" ? "Enter a Wi-Fi name to make a code" : "Type something to make a code"}</p>}
      </div>

      {projecting && svgUrl && (
        <div className="qr-overlay" role="dialog" aria-label="Fullscreen QR code" onClick={() => setProjecting(false)}>
          <div className="card qr-box" onClick={(e) => e.stopPropagation()}>
            <img src={svgUrl} alt="QR code" />
            <div className="qr-text">{mode === "wifi" ? `Wi-Fi: ${ssid}` : text}</div>
            <button className="btn" onClick={() => setProjecting(false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
