import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { copyImageBlob } from "./util";

type Level = "L" | "M" | "Q" | "H";
type Mode = "text" | "wifi";
type Security = "WPA" | "WEP" | "nopass";

function download(href: string, name: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
}

const escWifi = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");

export default function QrTool() {
  const [mode, setMode] = useState<Mode>("text");
  const [text, setText] = useState(location.origin);
  const [ssid, setSsid] = useState("");
  const [wifiPass, setWifiPass] = useState("");
  const [wifiSec, setWifiSec] = useState<Security>("WPA");
  const [level, setLevel] = useState<Level>("M");
  const [dark, setDark] = useState("#000000");
  const [light, setLight] = useState("#ffffff");
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [projecting, setProjecting] = useState(false);

  const payload =
    mode === "text"
      ? text
      : ssid.trim()
        ? `WIFI:T:${wifiSec};S:${escWifi(ssid.trim())};P:${wifiSec === "nopass" ? "" : escWifi(wifiPass)};;`
        : "";

  useEffect(() => {
    let current = true;
    if (!payload) return;
    QRCode.toString(payload, { type: "svg", margin: 2, errorCorrectionLevel: level, color: { dark, light } })
      .then((out) => current && (setSvg(out), setError(null)))
      .catch(() => current && (setSvg(null), setError("Too much text for one QR code.")));
    return () => {
      current = false;
    };
  }, [payload, level, dark, light]);

  useEffect(() => {
    if (!projecting) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setProjecting(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [projecting]);

  const shown = payload ? svg : null;
  const svgUrl = shown ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(shown)}` : null;

  async function makePngUrl() {
    return QRCode.toDataURL(payload, { width: 1024, margin: 2, errorCorrectionLevel: level, color: { dark, light } });
  }

  async function downloadPng() {
    download(await makePngUrl(), "qr-code.png");
  }

  async function copyPng() {
    const res = await fetch(await makePngUrl());
    const ok = await copyImageBlob(await res.blob());
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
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
            <textarea id="qr-text" value={text} onChange={(e) => setText(e.target.value)} rows={4} autoFocus />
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

        <label htmlFor="qr-level">Error correction</label>
        <select id="qr-level" value={level} onChange={(e) => setLevel(e.target.value as Level)}>
          <option value="L">Low (smallest)</option>
          <option value="M">Medium</option>
          <option value="Q">High</option>
          <option value="H">Highest (survives a logo or damage)</option>
        </select>

        <div className="json-bar">
          <label>Foreground <input type="color" value={dark} onChange={(e) => setDark(e.target.value)} aria-label="QR foreground colour" /></label>
          <label>Background <input type="color" value={light} onChange={(e) => setLight(e.target.value)} aria-label="QR background colour" /></label>
          {(dark !== "#000000" || light !== "#ffffff") && (
            <button className="btn small" onClick={() => (setDark("#000000"), setLight("#ffffff"))}>Reset colours</button>
          )}
        </div>

        {payload && error && <p className="side-note error">{error}</p>}
        <div className="qr-actions">
          <button className="btn primary" disabled={!shown} onClick={downloadPng}>Download PNG</button>
          <button className="btn" disabled={!svgUrl} onClick={() => svgUrl && download(svgUrl, "qr-code.svg")}>Download SVG</button>
          <button className="btn" disabled={!shown} onClick={copyPng}>{copied ? "Copied ✓" : "Copy PNG"}</button>
          <button className="btn" disabled={!svgUrl} onClick={() => setProjecting(true)}>Fullscreen</button>
        </div>
      </div>

      <div className="qr-preview" style={{ background: light }}>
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
