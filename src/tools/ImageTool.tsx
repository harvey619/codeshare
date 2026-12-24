import { useEffect, useRef, useState } from "react";
import { buildZip } from "../../shared/zip";
import { formatBytes } from "./lib";
import { DropZone } from "./shared";
import { baseName, canvasBlob, copyImageBlob, downloadBlob } from "./util";
import { takeHandoffImage } from "./handoff";

const FORMATS = [
  { type: "image/webp", ext: "webp", label: "WebP" },
  { type: "image/jpeg", ext: "jpg", label: "JPEG" },
  { type: "image/png", ext: "png", label: "PNG" },
] as const;
type Item = { id: string; name: string; before: number; blob: Blob | null; url: string | null; w: number; h: number; error: string | null };

async function encodeCanvas(canvas: HTMLCanvasElement, type: string, quality: number, targetKb: number) {
  if (type === "image/png" || targetKb <= 0) return canvasBlob(canvas, type, quality);
  const limit = targetKb * 1024;
  let best = await canvasBlob(canvas, type, quality);
  if (best.size <= limit) return best;
  let lo = 0.08, hi = quality;
  for (let i = 0; i < 6; i++) {
    const mid = (lo + hi) / 2;
    const trial = await canvasBlob(canvas, type, mid);
    if (trial.size <= limit) {
      best = trial;
      lo = mid;
    } else {
      hi = mid;
      if (trial.size < best.size) best = trial;
    }
  }
  return best;
}

async function convert(file: File, type: string, quality: number, maxSide: number, targetKb: number) {
  const bitmap = await createImageBitmap(file);
  const scale = maxSide > 0 ? Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height)) : 1;
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  if (type === "image/jpeg") {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return { blob: await encodeCanvas(canvas, type, quality, targetKb), w, h };
}

export default function ImageTool() {
  const [format, setFormat] = useState(0);
  const [quality, setQuality] = useState(80);
  const [maxSide, setMaxSide] = useState(0);
  const [targetKb, setTargetKb] = useState(0);
  const [items, setItems] = useState<Item[]>([]);
  const [sources, setSources] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const fmt = FORMATS[format];

  async function run(files: File[], f = fmt, q = quality, m = maxSide, kb = targetKb) {
    const images = files.filter((x) => x.type.startsWith("image/"));
    if (!images.length) return;
    setBusy(true);
    setSources(images);
    items.forEach((i) => i.url && URL.revokeObjectURL(i.url));
    const out: Item[] = [];
    for (let idx = 0; idx < images.length; idx++) {
      const file = images[idx];
      const name = `${baseName(file.name || "image")}.${f.ext}`;
      const id = `${idx}-${file.name}-${file.size}`;
      try {
        const { blob, w, h } = await convert(file, f.type, q / 100, m, kb);
        out.push({ id, name, before: file.size, blob, url: URL.createObjectURL(blob), w, h, error: null });
      } catch {
        out.push({ id, name: file.name, before: file.size, blob: null, url: null, w: 0, h: 0, error: "Couldn't read this image" });
      }
      setItems([...out]);
    }
    setBusy(false);
  }
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    takeHandoffImage("image").then((file) => file && runRef.current([file]));
  }, []);

  const redo = (f = fmt, q = quality, m = maxSide, kb = targetKb) => sources.length && run(sources, f, q, m, kb);

  function removeAt(idx: number) {
    const item = items[idx];
    if (item?.url) URL.revokeObjectURL(item.url);
    setItems((prev) => prev.filter((_, i) => i !== idx));
    setSources((prev) => prev.filter((_, i) => i !== idx));
  }

  function clearAll() {
    items.forEach((i) => i.url && URL.revokeObjectURL(i.url));
    setItems([]);
    setSources([]);
  }

  async function downloadZip() {
    const used = new Map<string, number>();
    const entries = await Promise.all(
      done.map(async (item) => {
        const count = used.get(item.name) ?? 0;
        used.set(item.name, count + 1);
        const name = count === 0 ? item.name : item.name.replace(/(\.[^.]+)$/, `-${count + 1}$1`);
        return { name, content: new Uint8Array(await item.blob!.arrayBuffer()) };
      }),
    );
    downloadBlob(new Blob([buildZip(entries)], { type: "application/zip" }), "images.zip");
  }

  const done = items.filter((i) => i.blob);
  const saved = done.reduce((n, i) => n + i.before - i.blob!.size, 0);

  return (
    <div className="stack">
      <div className="json-bar">
        <div className="seg" role="group" aria-label="Output format">
          {FORMATS.map((f, i) => (
            <button key={f.ext} className={format === i ? "active" : ""} aria-pressed={format === i} onClick={() => (setFormat(i), redo(f))}>{f.label}</button>
          ))}
        </div>
        {fmt.ext !== "png" && (
          <>
            <label>Quality <input type="range" min={10} max={100} step={5} value={quality} onChange={(e) => setQuality(Number(e.target.value))} onPointerUp={() => redo()} onKeyUp={() => redo()} /> <strong>{quality}</strong></label>
            <label title="Auto-lower quality to stay under this size (0 = off)">
              Target KB{" "}
              <input
                className="num"
                type="number"
                min={0}
                max={20000}
                step={50}
                value={targetKb || ""}
                placeholder="auto"
                aria-label="Target size in KB"
                onChange={(e) => {
                  const v = Math.max(0, Number(e.target.value) || 0);
                  setTargetKb(v);
                  redo(fmt, quality, maxSide, v);
                }}
              />
            </label>
          </>
        )}
        <label>
          Max size{" "}
          <select value={maxSide} onChange={(e) => (setMaxSide(Number(e.target.value)), redo(fmt, quality, Number(e.target.value)))}>
            <option value={0}>Original</option>
            <option value={3840}>3840 px</option>
            <option value={1920}>1920 px</option>
            <option value={1280}>1280 px</option>
            <option value={800}>800 px</option>
          </select>
        </label>
      </div>
      <DropZone accept="image/*" multiple title="Drop, paste or choose images" hint="PNG, JPEG, WebP, GIF, AVIF… drop more anytime" disabled={busy} onFiles={(f) => run([...sources, ...f])} />
      {fmt.ext === "png" && <p className="side-note">PNG keeps every pixel, so files can get bigger. Pick WebP or JPEG to shrink photos.</p>}

      {items.length > 0 && (
        <>
          <div className="json-bar">
            <strong>{done.length} {done.length === 1 ? "image" : "images"}</strong>
            {done.length > 0 && <span className={saved >= 0 ? "plus" : "minus"}>{saved >= 0 ? `saved ${formatBytes(saved)}` : `${formatBytes(-saved)} bigger`}</span>}
            {done.length > 1 && <button className="btn primary" onClick={downloadZip}>Download all (.zip)</button>}
            <button className="btn small" onClick={clearAll}>Clear</button>
          </div>
          <ul className="img-list">
            {items.map((i, n) => (
              <li key={i.id}>
                {i.url ? <img src={i.url} alt="" /> : <span className="img-missing" />}
                <span className="img-name">{i.name}</span>
                {i.blob ? (
                  <>
                    <span className="side-note">{i.w}×{i.h} · {formatBytes(i.before)} → <strong>{formatBytes(i.blob.size)}</strong> ({Math.round((i.blob.size / i.before - 1) * 100)}%)</span>
                    <button
                      className="btn small"
                      onClick={async () => {
                        if (await copyImageBlob(i.blob!)) {
                          setCopiedId(i.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        }
                      }}
                    >
                      {copiedId === i.id ? "Copied ✓" : "Copy"}
                    </button>
                    <button className="btn small" onClick={() => downloadBlob(i.blob!, i.name)}>Download</button>
                  </>
                ) : (
                  <span className="side-note error">{i.error}</span>
                )}
                <button className="btn small" onClick={() => removeAt(n)} aria-label={`Remove ${i.name}`}>✕</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
