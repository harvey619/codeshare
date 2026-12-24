// Renders Pygame draw ops onto a crisp HTML canvas and forwards keyboard/mouse events back to Python.

export type PygameInput =
  | { type: "keydown" | "keyup"; key: string }
  | { type: "mousedown" | "mouseup" | "mousemove"; x: number; y: number; btn?: number }
  | { type: "quit" };

export class PygameView {
  readonly stage = document.createElement("div");
  private display = document.createElement("canvas");
  private surfaces = new Map<number, HTMLCanvasElement>();
  private w = 640;
  private h = 480;
  private onInput: (ev: PygameInput) => void;
  private audioCtx: AudioContext | null = null;
  private musicEl: HTMLAudioElement | null = null;
  private chain: Promise<void> = Promise.resolve();
  title = "";

  constructor(onInput: (ev: PygameInput) => void = () => {}) {
    this.onInput = onInput;
    this.stage.tabIndex = 0;
    this.stage.className = "turtle-stage pg-stage listening";
    this.display.className = "turtle-layer";
    this.display.setAttribute("role", "img");
    this.display.setAttribute("aria-label", "Pygame canvas");
    this.stage.append(this.display);

    this.stage.addEventListener("keydown", (e) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
      this.onInput({ type: "keydown", key: e.key });
    });
    this.stage.addEventListener("keyup", (e) => {
      this.onInput({ type: "keyup", key: e.key });
    });
    this.display.addEventListener("pointerdown", (e) => {
      this.stage.focus();
      const [x, y] = this.toCanvas(e);
      this.onInput({ type: "mousedown", x, y, btn: e.button + 1 });
    });
    this.display.addEventListener("pointermove", (e) => {
      const [x, y] = this.toCanvas(e);
      this.onInput({ type: "mousemove", x, y });
    });
    this.display.addEventListener("pointerup", (e) => {
      const [x, y] = this.toCanvas(e);
      this.onInput({ type: "mouseup", x, y, btn: e.button + 1 });
    });
    this.init(640, 480);
  }

  private toCanvas(e: PointerEvent): [number, number] {
    const r = this.display.getBoundingClientRect();
    const scale = Math.min(r.width / this.w, r.height / this.h) || 1;
    const ox = r.left + (r.width - this.w * scale) / 2;
    const oy = r.top + (r.height - this.h * scale) / 2;
    return [Math.round((e.clientX - ox) / scale), Math.round((e.clientY - oy) / scale)];
  }

  private makeSurface(id: number, w: number, h: number) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, w);
    c.height = Math.max(1, h);
    this.surfaces.set(id, c);
    return c;
  }

  private init(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.display.width = w;
    this.display.height = h;
    this.surfaces.clear();
    this.makeSurface(0, w, h);
  }

  reset() {
    this.stopAudio();
    this.chain = Promise.resolve();
    this.init(640, 480);
  }

  stopAudio() {
    if (this.musicEl) {
      this.musicEl.pause();
      this.musicEl.currentTime = 0;
    }
  }

  focus() {
    this.stage.focus({ preventScroll: true });
  }

  /** Decode image in strict FIFO order so subsequent scale/rotate/blit ops wait for it. */
  loadImage(id: number, base64: string, mime: string) {
    this.chain = this.chain.then(
      () =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const c = this.surfaces.get(id) ?? this.makeSurface(id, img.naturalWidth, img.naturalHeight);
            c.width = img.naturalWidth || c.width;
            c.height = img.naturalHeight || c.height;
            c.getContext("2d")!.drawImage(img, 0, 0);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = `data:${mime};base64,${base64}`;
        }),
    );
  }

  music(cmd: string, data: { b64?: string; mime?: string; loop?: boolean; vol?: number }) {
    if (cmd === "load" && data.b64) {
      this.stopAudio();
      const el = new Audio(`data:${data.mime ?? "audio/mpeg"};base64,${data.b64}`);
      el.volume = data.vol ?? 1;
      this.musicEl = el;
    } else if (cmd === "play" && this.musicEl) {
      this.musicEl.loop = Boolean(data.loop);
      if (typeof data.vol === "number") this.musicEl.volume = data.vol;
      this.musicEl.currentTime = 0;
      this.musicEl.play().catch(() => {});
    } else if (cmd === "stop") {
      this.stopAudio();
    } else if (cmd === "pause" && this.musicEl) {
      this.musicEl.pause();
    } else if (cmd === "unpause" && this.musicEl) {
      this.musicEl.play().catch(() => {});
    } else if (cmd === "vol" && this.musicEl && typeof data.vol === "number") {
      this.musicEl.volume = data.vol;
    }
  }

  playSound(base64: string, mime: string, volume: number) {
    try {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const ctx = (this.audioCtx ??= new AudioContext());
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      ctx.decodeAudioData(bytes.buffer.slice(0)).then((buf) => {
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        gain.gain.value = volume;
        src.buffer = buf;
        src.connect(gain).connect(ctx.destination);
        src.start();
      }).catch(() => {
        // fallback for formats AudioContext couldn't decode directly
        const a = new Audio(`data:${mime};base64,${base64}`);
        a.volume = volume;
        a.play().catch(() => {});
      });
    } catch {
      // audio blocked
    }
  }

  push(ops: unknown[][]) {
    this.chain = this.chain.then(() => this.applyOps(ops));
  }

  private applyOps(ops: unknown[][]) {
    for (const op of ops) {
      const kind = op[0] as string;
      if (kind === "init") {
        this.init(op[1] as number, op[2] as number);
        this.focus();
      } else if (kind === "title") {
        this.title = String(op[1] ?? "");
      } else if (kind === "new") {
        this.makeSurface(op[1] as number, op[2] as number, op[3] as number);
      } else if (kind === "flip") {
        const back = this.surfaces.get(0);
        if (back) {
          const ctx = this.display.getContext("2d")!;
          ctx.clearRect(0, 0, this.w, this.h);
          ctx.drawImage(back, 0, 0);
        }
      } else if (kind === "fill") {
        const c = this.surfaces.get(op[1] as number);
        if (c) {
          const ctx = c.getContext("2d")!;
          ctx.fillStyle = op[2] as string;
          ctx.fillRect(0, 0, c.width, c.height);
        }
      } else if (kind === "blit") {
        const dst = this.surfaces.get(op[1] as number);
        const src = this.surfaces.get(op[2] as number);
        if (dst && src) {
          const ctx = dst.getContext("2d")!;
          ctx.save();
          ctx.globalAlpha = op[5] as number;
          if (op.length >= 10) {
            ctx.drawImage(src, op[6] as number, op[7] as number, op[8] as number, op[9] as number, op[3] as number, op[4] as number, op[8] as number, op[9] as number);
          } else {
            ctx.drawImage(src, op[3] as number, op[4] as number);
          }
          ctx.restore();
        }
      } else if (kind === "rect") {
        const c = this.surfaces.get(op[1] as number);
        if (!c) continue;
        const ctx = c.getContext("2d")!;
        const [, , color, x, y, w, h, width, radius] = op as [string, number, string, number, number, number, number, number, number];
        ctx.beginPath();
        if (radius > 0 && "roundRect" in ctx) ctx.roundRect(x, y, w, h, radius);
        else ctx.rect(x, y, w, h);
        if (width > 0) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); }
        else { ctx.fillStyle = color; ctx.fill(); }
      } else if (kind === "circle") {
        const c = this.surfaces.get(op[1] as number);
        if (!c) continue;
        const ctx = c.getContext("2d")!;
        const [, , color, cx, cy, rad, width] = op as [string, number, string, number, number, number, number];
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(0, rad), 0, Math.PI * 2);
        if (width > 0) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); }
        else { ctx.fillStyle = color; ctx.fill(); }
      } else if (kind === "ellipse") {
        const c = this.surfaces.get(op[1] as number);
        if (!c) continue;
        const ctx = c.getContext("2d")!;
        const [, , color, x, y, w, h, width] = op as [string, number, string, number, number, number, number, number];
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
        if (width > 0) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); }
        else { ctx.fillStyle = color; ctx.fill(); }
      } else if (kind === "line") {
        const c = this.surfaces.get(op[1] as number);
        if (!c) continue;
        const ctx = c.getContext("2d")!;
        const [, , color, x1, y1, x2, y2, width] = op as [string, number, string, number, number, number, number, number];
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      } else if (kind === "lines" || kind === "poly") {
        const c = this.surfaces.get(op[1] as number);
        if (!c) continue;
        const ctx = c.getContext("2d")!;
        const pts = (kind === "lines" ? op[4] : op[3]) as [number, number][];
        if (!pts.length) continue;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        if (kind === "poly" || op[3]) ctx.closePath();
        const width = (kind === "lines" ? op[5] : op[4]) as number;
        if (width > 0 || kind === "lines") { ctx.strokeStyle = op[2] as string; ctx.lineWidth = Math.max(1, width); ctx.stroke(); }
        else { ctx.fillStyle = op[2] as string; ctx.fill(); }
      } else if (kind === "text") {
        const c = this.surfaces.get(op[1] as number);
        if (!c) continue;
        const [, , text, fontCss, color, bg] = op as [string, number, string, string, string, string | null];
        const ctx = c.getContext("2d")!;
        ctx.font = fontCss;
        const m = ctx.measureText(text);
        const w = Math.max(1, Math.ceil(m.width) + 2);
        c.width = w;
        ctx.font = fontCss;
        if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height); }
        ctx.fillStyle = color;
        ctx.textBaseline = "top";
        ctx.fillText(text, 1, 2);
      } else if (kind === "scale") {
        const dst = this.surfaces.get(op[1] as number);
        const src = this.surfaces.get(op[2] as number);
        if (dst && src) dst.getContext("2d")!.drawImage(src, 0, 0, op[3] as number, op[4] as number);
      } else if (kind === "rotate") {
        const dst = this.surfaces.get(op[1] as number);
        const src = this.surfaces.get(op[2] as number);
        if (dst && src) {
          const ctx = dst.getContext("2d")!;
          ctx.save();
          ctx.translate(dst.width / 2, dst.height / 2);
          ctx.rotate((-(op[3] as number) * Math.PI) / 180);
          ctx.drawImage(src, -src.width / 2, -src.height / 2);
          ctx.restore();
        }
      } else if (kind === "flipSurf") {
        const dst = this.surfaces.get(op[1] as number);
        const src = this.surfaces.get(op[2] as number);
        if (dst && src) {
          const ctx = dst.getContext("2d")!;
          ctx.save();
          ctx.translate(op[3] ? dst.width : 0, op[4] ? dst.height : 0);
          ctx.scale(op[3] ? -1 : 1, op[4] ? -1 : 1);
          ctx.drawImage(src, 0, 0);
          ctx.restore();
        }
      }
    }
  }

  toPngBlob(): Promise<Blob> {
    return new Promise((resolve, reject) =>
      this.display.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't save frame"))), "image/png"),
    );
  }
}
