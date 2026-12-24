import { useMemo, useRef, useState } from "react";
import { base64Decode, base64Encode, decodeJwt, htmlDecode, htmlEncode } from "./lib";
import { CopyButton } from "./shared";

type Mode = "Base64" | "URL" | "HTML" | "Hex" | "Binary" | "JWT";
const MODES: Mode[] = ["Base64", "URL", "HTML", "Hex", "Binary", "JWT"];

function hexEncode(text: string) {
  return [...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, "0")).join(" ");
}
function hexDecode(hex: string) {
  const clean = hex.trim().replace(/\s+/g, "");
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) throw new Error("bad hex");
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function binEncode(text: string) {
  return [...new TextEncoder().encode(text)].map((b) => b.toString(2).padStart(8, "0")).join(" ");
}
function binDecode(bin: string) {
  const clean = bin.trim().replace(/\s+/g, "");
  if (!clean || clean.length % 8 !== 0 || !/^[01]+$/.test(clean)) throw new Error("bad binary");
  const bytes = new Uint8Array(clean.length / 8);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 8, i * 8 + 8), 2);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function jwtStatus(payload: Record<string, unknown>): { label: string; expired: boolean } | null {
  if (typeof payload.exp !== "number") return null;
  const diffSec = Math.round(payload.exp - Date.now() / 1000);
  const abs = Math.abs(diffSec);
  const span = abs < 60 ? `${abs}s` : abs < 3600 ? `${Math.round(abs / 60)}m` : abs < 86400 ? `${Math.round(abs / 3600)}h` : `${Math.round(abs / 86400)}d`;
  return diffSec <= 0 ? { label: `Expired ${span} ago`, expired: true } : { label: `Valid for ${span}`, expired: false };
}

function convert(mode: Mode, decode: boolean, input: string): { text: string; jwtBadge?: { label: string; expired: boolean } | null } {
  if (mode === "JWT") {
    const { header, payload } = decodeJwt(input);
    const times = (["iat", "nbf", "exp"] as const)
      .filter((k) => typeof payload[k] === "number")
      .map((k) => `${k}: ${new Date((payload[k] as number) * 1000).toLocaleString()}`);
    return {
      text: `// header\n${JSON.stringify(header, null, 2)}\n\n// payload\n${JSON.stringify(payload, null, 2)}${times.length ? `\n\n// times\n${times.join("\n")}` : ""}`,
      jwtBadge: jwtStatus(payload),
    };
  }
  if (mode === "Base64") return { text: decode ? base64Decode(input) : base64Encode(input) };
  if (mode === "URL") return { text: decode ? decodeURIComponent(input) : encodeURIComponent(input) };
  if (mode === "Hex") return { text: decode ? hexDecode(input) : hexEncode(input) };
  if (mode === "Binary") return { text: decode ? binDecode(input) : binEncode(input) };
  return { text: decode ? htmlDecode(input) : htmlEncode(input) };
}

export default function EncodeTool() {
  const [mode, setMode] = useState<Mode>("Base64");
  const [decode, setDecode] = useState(false);
  const [input, setInput] = useState("Hello, class! 👋");
  const [fileDataUrl, setFileDataUrl] = useState<{ name: string; url: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const isJwt = mode === "JWT";

  const { output, error, jwtBadge } = useMemo(() => {
    if (!input) return { output: "", error: null, jwtBadge: null };
    try {
      const res = convert(mode, decode || isJwt, input);
      return { output: res.text, error: null, jwtBadge: res.jwtBadge ?? null };
    } catch (err) {
      const why = err instanceof Error && isJwt ? err.message : `That isn't valid ${mode} to decode`;
      return { output: "", error: why, jwtBadge: null };
    }
  }, [mode, decode, isJwt, input]);

  function loadFileAsDataUrl(file: File | undefined) {
    if (!file) return;
    if (file.size > 5_000_000) return;
    const reader = new FileReader();
    reader.onload = () => setFileDataUrl({ name: file.name, url: String(reader.result ?? "") });
    reader.readAsDataURL(file);
  }

  return (
    <div className="stack">
      <div className="json-bar">
        <div className="seg" role="group" aria-label="Format">
          {MODES.map((m) => (
            <button key={m} className={mode === m ? "active" : ""} aria-pressed={mode === m} onClick={() => setMode(m)}>{m}</button>
          ))}
        </div>
        {!isJwt && (
          <div className="seg" role="group" aria-label="Direction">
            <button className={!decode ? "active" : ""} aria-pressed={!decode} onClick={() => setDecode(false)}>Encode</button>
            <button className={decode ? "active" : ""} aria-pressed={decode} onClick={() => setDecode(true)}>Decode</button>
          </div>
        )}
        {!isJwt && <button className="btn small" disabled={!output} onClick={() => (setInput(output), setDecode(!decode))}>⇅ Swap</button>}
        {mode === "Base64" && (
          <>
            <button className="btn small" onClick={() => fileInput.current?.click()}>File → Data URL</button>
            <input ref={fileInput} type="file" hidden onChange={(e) => { loadFileAsDataUrl(e.target.files?.[0]); e.target.value = ""; }} />
          </>
        )}
      </div>
      <label className="field">
        {isJwt ? "Token" : "Input"}
        <textarea
          className={`code-area short${dragging ? " drop-over" : ""}`}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files[0];
            if (!f) return;
            if (mode === "Base64") loadFileAsDataUrl(f);
            else f.text().then(setInput);
          }}
          spellCheck={false}
          placeholder={isJwt ? "Paste a JWT (eyJ…)" : "Type, paste or drop a file"}
        />
      </label>
      {isJwt && (
        <div className="json-bar">
          {jwtBadge && <span className={`badge ${jwtBadge.expired ? "Fail" : "AA"}`}>{jwtBadge.label}</span>}
          <span className="side-note">Decoded here in your browser. This shows what's inside a token; it does not check the signature.</span>
        </div>
      )}
      {error && <p className="json-status bad" role="status">✗ {error}</p>}
      <label className="field">
        <span className="field-head">Output <CopyButton text={output} /></span>
        <textarea className="code-area short" value={output} readOnly spellCheck={false} aria-label="Output" />
      </label>
      {mode === "Base64" && fileDataUrl && (
        <section className="card">
          <div className="field-head">
            <span>File Data URL ({fileDataUrl.name})</span>
            <CopyButton text={fileDataUrl.url} />
          </div>
          <textarea className="code-area short" value={fileDataUrl.url} readOnly spellCheck={false} aria-label="File Data URL" />
        </section>
      )}
    </div>
  );
}
