import { useCallback, useEffect, useRef, useState } from "react";
import type { Device, FromWorker, ToWorker } from "./bg.worker";
import { compositeCutout, guidedRefineMask, paintMaskStroke } from "./bgRefine";
import { canvasBlob, copyImageBlob } from "./util";
import { sendImageToTool, takeHandoffImage } from "./handoff";

const MAX_SIDE = 4096;
const MAX_FILE = 25_000_000;
const MAX_HISTORY = 20;
let cpuOnly = false;

type BgFill = "transparent" | "white" | "black" | "blur" | "custom";
type BrushMode = "view" | "erase" | "recover";
type Phase =
  | { kind: "idle" }
  | { kind: "loading"; percent: number | null; device: Device | null; fellBack?: boolean }
  | { kind: "working"; device: Device | null }
  | { kind: "done" }
  | { kind: "error"; message: string };

type ResultState = {
  orig: ImageData;
  aiMask: Uint8Array;
  mask: Uint8Array;
  width: number;
  height: number;
};

async function decode(file: File) {
  const probe = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(probe.width, probe.height));
  const width = Math.round(probe.width * scale);
  const height = Math.round(probe.height * scale);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(probe, 0, 0, width, height);
  probe.close();
  return { canvas, ctx, width, height };
}

export default function BgTool() {
  const worker = useRef<Worker | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const editCanvas = useRef<HTMLCanvasElement>(null);
  const resultData = useRef<ResultState | null>(null);
  const historyRef = useRef<Uint8Array[]>([]);
  const afterBlob = useRef<Blob | null>(null);
  const painting = useRef(false);
  const lastPt = useRef<{ x: number; y: number } | null>(null);

  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [before, setBefore] = useState<string | null>(null);
  const [after, setAfter] = useState<string | null>(null);
  const [name, setName] = useState("image");
  const [dragging, setDragging] = useState(false);
  const [fill, setFill] = useState<BgFill>("transparent");
  const [customColor, setCustomColor] = useState("#7c5cff");
  const [decontaminate, setDecontaminate] = useState(true);
  const [edgeSnap, setEdgeSnap] = useState(true);
  const [brushMode, setBrushMode] = useState<BrushMode>("view");
  const [brushSize, setBrushSize] = useState(32);
  const [softBrush, setSoftBrush] = useState(true);
  const [showGhost, setShowGhost] = useState(true);
  const [historyLen, setHistoryLen] = useState(0);
  const [cursor, setCursor] = useState<{ x: number; y: number; r: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const busy = phase.kind === "loading" || phase.kind === "working";

  useEffect(() => () => worker.current?.terminate(), []);
  useEffect(() => () => void (before && URL.revokeObjectURL(before)), [before]);
  useEffect(() => () => void (after && URL.revokeObjectURL(after)), [after]);

  const drawCanvas = useCallback(
    (mode: BgFill, color: string, decontam: boolean, ghost: boolean, activeBrush: BrushMode) => {
      const data = resultData.current;
      if (!data) return null;
      const { orig, mask, width, height } = data;

      const fgCanvas = document.createElement("canvas");
      fgCanvas.width = width;
      fgCanvas.height = height;
      const fgCtx = fgCanvas.getContext("2d")!;
      const cutBytes = compositeCutout(orig.data, mask, width, height, decontam);
      fgCtx.putImageData(new ImageData(new Uint8ClampedArray(cutBytes), width, height), 0, 0);

      const out = document.createElement("canvas");
      out.width = width;
      out.height = height;
      const ctx = out.getContext("2d")!;
      if (mode === "white" || mode === "black" || mode === "custom") {
        ctx.fillStyle = mode === "white" ? "#ffffff" : mode === "black" ? "#111111" : color;
        ctx.fillRect(0, 0, width, height);
      } else if (mode === "blur") {
        const bgCanvas = document.createElement("canvas");
        bgCanvas.width = width;
        bgCanvas.height = height;
        bgCanvas.getContext("2d")!.putImageData(orig, 0, 0);
        ctx.filter = `blur(${Math.max(8, Math.round(Math.max(width, height) * 0.018))}px)`;
        ctx.drawImage(bgCanvas, 0, 0);
        ctx.filter = "none";
      }
      ctx.drawImage(fgCanvas, 0, 0);

      // Update live interactive preview canvas (with optional faint original ghost in Recover mode).
      const live = editCanvas.current;
      if (live) {
        if (live.width !== width || live.height !== height) {
          live.width = width;
          live.height = height;
        }
        const lctx = live.getContext("2d")!;
        lctx.clearRect(0, 0, width, height);
        if (ghost && activeBrush === "recover") {
          const origCanvas = document.createElement("canvas");
          origCanvas.width = width;
          origCanvas.height = height;
          origCanvas.getContext("2d")!.putImageData(orig, 0, 0);
          lctx.save();
          lctx.globalAlpha = 0.28;
          lctx.drawImage(origCanvas, 0, 0);
          lctx.restore();
        }
        lctx.drawImage(out, 0, 0);
      }

      return out;
    },
    [],
  );

  const exportOutput = useCallback(async () => {
    const out = drawCanvas(fill, customColor, decontaminate, showGhost, brushMode);
    if (!out) return;
    const blob = await canvasBlob(out, "image/png");
    afterBlob.current = blob;
    setAfter(URL.createObjectURL(blob));
  }, [fill, customColor, decontaminate, showGhost, brushMode, drawCanvas]);

  useEffect(() => {
    if (phase.kind !== "done") return;
    let alive = true;
    const out = drawCanvas(fill, customColor, decontaminate, showGhost, brushMode);
    if (!out) return;
    canvasBlob(out, "image/png").then((blob) => {
      if (!alive) return;
      afterBlob.current = blob;
      setAfter(URL.createObjectURL(blob));
    });
    return () => {
      alive = false;
    };
  }, [phase.kind, fill, customColor, decontaminate, showGhost, brushMode, drawCanvas]);

  // Undo shortcut (Ctrl/Cmd+Z) and brush size shortcuts ([ and ]).
  const undo = useCallback(() => {
    const data = resultData.current;
    const prev = historyRef.current.pop();
    if (!data || !prev) return;
    data.mask = prev;
    setHistoryLen(historyRef.current.length);
    void exportOutput();
  }, [exportOutput]);

  useEffect(() => {
    if (phase.kind !== "done") return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        if (historyRef.current.length > 0) {
          e.preventDefault();
          undo();
        }
      } else if (brushMode !== "view" && e.key === "[") {
        setBrushSize((s) => Math.max(6, s - 6));
      } else if (brushMode !== "view" && e.key === "]") {
        setBrushSize((s) => Math.min(140, s + 6));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [phase.kind, brushMode, undo]);

  function getWorker() {
    worker.current ??= new Worker(new URL("./bg.worker.ts", import.meta.url), { type: "module" });
    return worker.current;
  }

  function freshWorker() {
    worker.current?.terminate();
    worker.current = null;
    return getWorker();
  }

  async function run(file: File) {
    if (busy) return;
    if (!file.type.startsWith("image/")) return setPhase({ kind: "error", message: "That isn't an image." });
    if (file.size > MAX_FILE) return setPhase({ kind: "error", message: "Image is over 25 MB." });

    setName(file.name.replace(/\.[^.]+$/, "") || "image");
    setBefore(URL.createObjectURL(file));
    setAfter(null);
    resultData.current = null;
    historyRef.current = [];
    setHistoryLen(0);
    setBrushMode("view");
    afterBlob.current = null;
    setPhase({ kind: "loading", percent: null, device: null });

    let decoded;
    try {
      decoded = await decode(file);
    } catch {
      return setPhase({ kind: "error", message: "Couldn't read that image." });
    }
    const { ctx, width, height } = decoded;
    const pixels = ctx.getImageData(0, 0, width, height);

    const send = (w: Worker) => {
      const copy = pixels.data.slice().buffer;
      w.onmessage = onMessage;
      w.postMessage({ type: "run", pixels: copy, width, height, cpuOnly } satisfies ToWorker, [copy]);
    };
    const onMessage = async (e: MessageEvent<FromWorker>) => {
      const msg = e.data;
      if (msg.type === "progress") {
        const percent = msg.total ? Math.round((msg.loaded / msg.total) * 100) : null;
        setPhase((p) => ({ kind: "loading", percent, device: msg.device, fellBack: p.kind === "loading" && p.fellBack }));
      } else if (msg.type === "gpu-failed") {
        cpuOnly = true;
        setPhase({ kind: "loading", percent: null, device: "wasm", fellBack: true });
        send(freshWorker());
      } else if (msg.type === "ready") {
        setPhase({ kind: "working", device: msg.device });
      } else if (msg.type === "error") {
        setPhase({ kind: "error", message: `Background removal failed: ${msg.message}` });
      } else if (msg.type === "mask") {
        const aiMask = new Uint8Array(msg.mask);
        const radius = Math.max(2, Math.min(8, Math.round(Math.max(width, height) / 260)));
        const refined = edgeSnap ? guidedRefineMask(pixels.data, aiMask, width, height, radius) : aiMask.slice();
        resultData.current = { orig: pixels, aiMask, mask: refined, width, height };
        setPhase({ kind: "done" });
      }
    };
    send(getWorker());
  }

  function toggleEdgeSnap(next: boolean) {
    setEdgeSnap(next);
    const data = resultData.current;
    if (!data) return;
    historyRef.current.push(data.mask.slice());
    if (historyRef.current.length > MAX_HISTORY) historyRef.current.shift();
    setHistoryLen(historyRef.current.length);
    const radius = Math.max(2, Math.min(8, Math.round(Math.max(data.width, data.height) / 260)));
    data.mask = next ? guidedRefineMask(data.orig.data, data.aiMask, data.width, data.height, radius) : data.aiMask.slice();
    void exportOutput();
  }

  function resetMask() {
    const data = resultData.current;
    if (!data) return;
    historyRef.current.push(data.mask.slice());
    if (historyRef.current.length > MAX_HISTORY) historyRef.current.shift();
    setHistoryLen(historyRef.current.length);
    const radius = Math.max(2, Math.min(8, Math.round(Math.max(data.width, data.height) / 260)));
    data.mask = edgeSnap ? guidedRefineMask(data.orig.data, data.aiMask, data.width, data.height, radius) : data.aiMask.slice();
    void exportOutput();
  }

  function canvasCoords(e: React.PointerEvent<HTMLCanvasElement>) {
    const el = editCanvas.current!;
    const rect = el.getBoundingClientRect();
    const scaleX = el.width / rect.width;
    const scaleY = el.height / rect.height;
    return {
      imgX: (e.clientX - rect.left) * scaleX,
      imgY: (e.clientY - rect.top) * scaleY,
      viewX: e.clientX - rect.left,
      viewY: e.clientY - rect.top,
      viewR: brushSize / 2,
      imgR: (brushSize / 2) * ((scaleX + scaleY) / 2),
    };
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (brushMode === "view" || !resultData.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const data = resultData.current;
    historyRef.current.push(data.mask.slice());
    if (historyRef.current.length > MAX_HISTORY) historyRef.current.shift();
    setHistoryLen(historyRef.current.length);

    painting.current = true;
    const pt = canvasCoords(e);
    lastPt.current = { x: pt.imgX, y: pt.imgY };
    setCursor({ x: pt.viewX, y: pt.viewY, r: pt.viewR });
    paintMaskStroke(data.mask, data.width, data.height, pt.imgX, pt.imgY, pt.imgX, pt.imgY, pt.imgR, brushMode, softBrush);
    drawCanvas(fill, customColor, decontaminate, showGhost, brushMode);
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (brushMode === "view" || !resultData.current) return;
    const pt = canvasCoords(e);
    setCursor({ x: pt.viewX, y: pt.viewY, r: pt.viewR });
    if (!painting.current || !lastPt.current) return;
    const data = resultData.current;
    paintMaskStroke(
      data.mask,
      data.width,
      data.height,
      lastPt.current.x,
      lastPt.current.y,
      pt.imgX,
      pt.imgY,
      pt.imgR,
      brushMode,
      softBrush,
    );
    lastPt.current = { x: pt.imgX, y: pt.imgY };
    drawCanvas(fill, customColor, decontaminate, showGhost, brushMode);
  }

  function onPointerUp() {
    if (!painting.current) return;
    painting.current = false;
    lastPt.current = null;
    void exportOutput();
  }

  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    takeHandoffImage("bg").then((file) => file && runRef.current(file));
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (file) {
        e.preventDefault();
        runRef.current(file);
      }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  function status() {
    switch (phase.kind) {
      case "loading": {
        const size = phase.device === "wasm" ? "~190 MB" : "~100 MB";
        const why = phase.fellBack && <p className="side-note">Your GPU can't run this model, switching to the CPU version…</p>;
        if (phase.percent === null) return why || <p className="side-note">Starting…</p>;
        return (
          <div className="bg-progress">
            {why}
            <p className="side-note">Downloading the model ({size}, only the first time): {phase.percent}%</p>
            <progress max={100} value={phase.percent} />
          </div>
        );
      }
      case "working":
        return <p className="side-note">Removing background{phase.device === "wasm" ? " (no GPU, this can take a while)" : ""}…</p>;
      case "error":
        return <p className="side-note error">{phase.message}</p>;
      default:
        return null;
    }
  }

  return (
    <div className="bg">
      <p className="side-note">
        Runs entirely in your browser with BiRefNet AI + edge-guided refinement &amp; manual Eraser / Recover touch-up brushes. Your image never leaves your device.
      </p>

      <button
        className={`bg-drop${dragging ? " over" : ""}`}
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files[0];
          if (file) run(file);
        }}
      >
        <strong>Drop, paste or choose an image</strong>
        <span>PNG, JPEG, WebP, up to 25 MB</span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) run(file);
          e.target.value = "";
        }}
      />

      {status()}

      {phase.kind === "done" && (
        <div className="card bg-controls">
          <div className="json-bar">
            <span>Touch up</span>
            <div className="seg" role="group" aria-label="Touch-up tool">
              <button className={brushMode === "view" ? "active" : ""} aria-pressed={brushMode === "view"} onClick={() => setBrushMode("view")}>
                View
              </button>
              <button className={brushMode === "erase" ? "active" : ""} aria-pressed={brushMode === "erase"} onClick={() => setBrushMode("erase")}>
                Eraser
              </button>
              <button className={brushMode === "recover" ? "active" : ""} aria-pressed={brushMode === "recover"} onClick={() => setBrushMode("recover")}>
                Recover
              </button>
            </div>
            {brushMode !== "view" && (
              <>
                <label>
                  Brush {brushSize}px
                  <input type="range" min={6} max={140} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} aria-label="Brush size" />
                </label>
                <label>
                  <input type="checkbox" checked={softBrush} onChange={(e) => setSoftBrush(e.target.checked)} /> Soft edge
                </label>
                {brushMode === "recover" && (
                  <label>
                    <input type="checkbox" checked={showGhost} onChange={(e) => setShowGhost(e.target.checked)} /> Show original guide
                  </label>
                )}
              </>
            )}
            <button className="btn small" disabled={historyLen === 0} onClick={undo} title="Undo last brush stroke (Ctrl/Cmd + Z)">
              Undo{historyLen > 0 ? ` (${historyLen})` : ""}
            </button>
            <button className="btn small" onClick={resetMask} title="Reset manual brush edits back to AI mask">
              Reset mask
            </button>
          </div>

          <div className="json-bar">
            <span>Background</span>
            <div className="seg" role="group" aria-label="Background fill">
              {([["transparent", "Transparent"], ["white", "White"], ["black", "Black"], ["blur", "Blur"], ["custom", "Colour"]] as const).map(([m, label]) => (
                <button key={m} className={fill === m ? "active" : ""} aria-pressed={fill === m} onClick={() => setFill(m)}>{label}</button>
              ))}
            </div>
            {fill === "custom" && <input type="color" value={customColor} onChange={(e) => setCustomColor(e.target.value)} aria-label="Background colour" />}
            <label title="Snaps AI mask edges tightly onto crisp high-resolution edges">
              <input type="checkbox" checked={edgeSnap} onChange={(e) => toggleEdgeSnap(e.target.checked)} /> Edge snap
            </label>
            <label title="Removes colour halo/fringe along semi-transparent edges">
              <input type="checkbox" checked={decontaminate} onChange={(e) => setDecontaminate(e.target.checked)} /> Remove halo
            </label>
          </div>
          {brushMode !== "view" && (
            <p className="side-note">
              {brushMode === "erase"
                ? "Paint over any leftover background to erase it. Use [ and ] to resize brush."
                : "Paint over any missing area to recover it from the original photo. Use [ and ] to resize brush."}
            </p>
          )}
        </div>
      )}

      {before && (
        <div className="bg-compare">
          <figure>
            <figcaption>Before</figcaption>
            <img src={before} alt="Original" />
          </figure>
          <figure>
            <figcaption>
              After {brushMode === "erase" ? "· Erasing" : brushMode === "recover" ? "· Recovering" : ""}
            </figcaption>
            {phase.kind === "done" ? (
              <div
                className={`bg-edit-stage${fill === "transparent" ? " checker" : ""}`}
                onPointerLeave={() => setCursor(null)}
              >
                <div className={`bg-edit-wrap${brushMode !== "view" ? " brushing" : ""}`}>
                  <canvas
                    ref={editCanvas}
                    className="bg-edit-canvas"
                    aria-label="Refined cutout canvas"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                  />
                  {cursor && brushMode !== "view" && (
                    <span
                      className={`bg-brush-cursor ${brushMode}`}
                      aria-hidden="true"
                      style={{
                        width: cursor.r * 2,
                        height: cursor.r * 2,
                        transform: `translate(${cursor.x - cursor.r}px, ${cursor.y - cursor.r}px)`,
                      }}
                    />
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-wait checker" />
            )}
          </figure>
        </div>
      )}

      {after && (
        <div className="json-bar">
          <a className="btn primary" href={after} download={`${name}-no-bg.png`}>Download PNG</a>
          <button
            className="btn"
            onClick={async () => {
              if (afterBlob.current && (await copyImageBlob(afterBlob.current))) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }
            }}
          >
            {copied ? "Copied ✓" : "Copy PNG"}
          </button>
          <button className="btn" onClick={() => afterBlob.current && sendImageToTool(afterBlob.current, `${name}-no-bg.png`, "crop")}>
            Resize &amp; crop →
          </button>
          <button className="btn" onClick={() => afterBlob.current && sendImageToTool(afterBlob.current, `${name}-no-bg.png`, "image")}>
            Compress →
          </button>
        </div>
      )}
    </div>
  );
}
