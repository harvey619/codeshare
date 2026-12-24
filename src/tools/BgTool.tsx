import { useCallback, useEffect, useRef, useState } from "react";
import type { Device, FromWorker, ToWorker } from "./bg.worker";
import { canvasBlob, copyImageBlob } from "./util";
import { sendImageToTool, takeHandoffImage } from "./handoff";

const MAX_SIDE = 4096;
const MAX_FILE = 25_000_000;
let cpuOnly = false;

type BgFill = "transparent" | "white" | "black" | "blur" | "custom";
type Phase =
  | { kind: "idle" }
  | { kind: "loading"; percent: number | null; device: Device | null; fellBack?: boolean }
  | { kind: "working"; device: Device | null }
  | { kind: "done" }
  | { kind: "error"; message: string };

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
  const resultData = useRef<{ orig: ImageData; mask: Uint8Array; width: number; height: number } | null>(null);
  const afterBlob = useRef<Blob | null>(null);

  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [before, setBefore] = useState<string | null>(null);
  const [after, setAfter] = useState<string | null>(null);
  const [name, setName] = useState("image");
  const [dragging, setDragging] = useState(false);
  const [fill, setFill] = useState<BgFill>("transparent");
  const [customColor, setCustomColor] = useState("#7c5cff");
  const [copied, setCopied] = useState(false);
  const busy = phase.kind === "loading" || phase.kind === "working";

  useEffect(() => () => worker.current?.terminate(), []);
  useEffect(() => () => void (before && URL.revokeObjectURL(before)), [before]);
  useEffect(() => () => void (after && URL.revokeObjectURL(after)), [after]);

  const composite = useCallback(async (mode: BgFill, color: string) => {
    const data = resultData.current;
    if (!data) return;
    const { orig, mask, width, height } = data;
    const fgCanvas = document.createElement("canvas");
    fgCanvas.width = width;
    fgCanvas.height = height;
    const fgCtx = fgCanvas.getContext("2d")!;
    const cut = new ImageData(new Uint8ClampedArray(orig.data), width, height);
    for (let i = 0; i < mask.length; i++) cut.data[i * 4 + 3] = mask[i];
    fgCtx.putImageData(cut, 0, 0);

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
    const blob = await canvasBlob(out, "image/png");
    afterBlob.current = blob;
    setAfter(URL.createObjectURL(blob));
  }, []);

  useEffect(() => {
    if (phase.kind === "done") composite(fill, customColor);
  }, [phase.kind, fill, customColor, composite]);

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
        resultData.current = { orig: pixels, mask: new Uint8Array(msg.mask), width, height };
        setPhase({ kind: "done" });
      }
    };
    send(getWorker());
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
        Runs entirely in your browser. Your image never leaves your device. The first use downloads a free AI model
        (BiRefNet, MIT licence) which is then cached.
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
        <div className="json-bar">
          <span>Background</span>
          <div className="seg" role="group" aria-label="Background fill">
            {([["transparent", "Transparent"], ["white", "White"], ["black", "Black"], ["blur", "Blur"], ["custom", "Colour"]] as const).map(([m, label]) => (
              <button key={m} className={fill === m ? "active" : ""} aria-pressed={fill === m} onClick={() => setFill(m)}>{label}</button>
            ))}
          </div>
          {fill === "custom" && <input type="color" value={customColor} onChange={(e) => setCustomColor(e.target.value)} aria-label="Background colour" />}
        </div>
      )}

      {before && (
        <div className="bg-compare">
          <figure>
            <figcaption>Before</figcaption>
            <img src={before} alt="Original" />
          </figure>
          <figure>
            <figcaption>After</figcaption>
            {after ? <img className={fill === "transparent" ? "checker" : ""} src={after} alt="Background removed" /> : <div className="bg-wait checker" />}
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
            Resize & crop →
          </button>
          <button className="btn" onClick={() => afterBlob.current && sendImageToTool(afterBlob.current, `${name}-no-bg.png`, "image")}>
            Compress →
          </button>
        </div>
      )}
    </div>
  );
}
