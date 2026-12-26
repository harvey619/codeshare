// Runs student code safely. Everything executes inside a sandboxed iframe (`allow-scripts`
// only, so it gets an opaque origin: no access to this site, its storage or cookies), and
// inside a Web Worker there, so an infinite loop can't freeze the page and Stop can kill it.

// 0.29.x is the last line that runs in a classic worker. Newer Pyodide needs a module worker,
// which browsers won't start from a blob inside a sandboxed (opaque-origin) frame.
export const PYODIDE_VERSION = "0.29.5";
const PYODIDE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

import TURTLE_PY from "./turtle.py?raw";
import PYGAME_PY from "./pygame.py?raw";
import type { TurtleInput, TurtleOp } from "./turtleView";
import type { PygameInput } from "./pygameView";

export type RunFile = { name: string; text: string };
export type RunAsset = { name: string; bytes: ArrayBuffer };
export type OutLine = { stream: "log" | "warn" | "error" | "info" | "input"; text: string };
export type RunEvent =
  | { type: "out"; stream: OutLine["stream"]; text: string }
  | { type: "status"; text: string }
  /** The program called input() and is paused until sendInput(). */
  | { type: "input"; prompt: string }
  /** Drawing steps from turtle. */
  | { type: "turtle"; ops: TurtleOp[] }
  /** turtle is waiting until at most `pending` steps are left to draw; answer with turtleReady(). */
  | { type: "turtleWait"; pending: number }
  /** The program called listen(): give the drawing the keyboard. */
  | { type: "turtleListen" }
  /** Whether the program has key, click or timer handlers (the drawing then sends events). */
  | { type: "turtleEvents"; on: boolean }
  /** Drawing steps, image loads, and sound effects from pygame. */
  | { type: "pg"; ops: unknown[][] }
  | { type: "pgImage"; id: number; b64: string; mime: string }
  | { type: "pgSound"; b64: string; mime: string; vol: number }
  | { type: "pgMusic"; cmd: string; data: { b64?: string; mime?: string; loop?: boolean; vol?: number } }
  /** Whether this browser can pause Python for input() (JSPI), sent once Python is loaded. */
  | { type: "mode"; interactive: boolean }
  | { type: "done"; stopped?: boolean };

// Plain JavaScript console programs. `prompt()` reads lines from the Input box.
const JS_WORKER = `
const fmt = (a) => {
  if (typeof a === "string") return a;
  if (a instanceof Error) return a.stack || String(a);
  try { const s = JSON.stringify(a, null, 2); return s === undefined ? String(a) : s; } catch { return String(a); }
};
const send = (stream, args) => postMessage({ type: "out", stream, text: args.map(fmt).join(" ") });
console.log = console.info = console.debug = console.table = (...a) => send("log", a);
console.warn = (...a) => send("warn", a);
console.error = (...a) => send("error", a);
self.addEventListener("unhandledrejection", (e) => send("error", ["Uncaught (in promise) " + fmt(e.reason)]));
onmessage = async (e) => {
  const lines = e.data.stdin === "" ? [] : e.data.stdin.split("\\n");
  let i = 0;
  self.prompt = () => (i < lines.length ? lines[i++] : null);
  self.alert = (m) => send("info", [String(m)]);
  try {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    await new AsyncFunction(e.data.code)();
  } catch (err) {
    send("error", [err]);
  }
  postMessage({ type: "done" });
};`;

// Python via Pyodide, kept loaded between runs (the first run downloads it).
const PY_WORKER = `
importScripts("${PYODIDE}pyodide.js");
let py = null;
let interactive = false;
let answer = null; // resolves the input() that is waiting
let turtleReady = null; // resolves turtle's wait for the page to catch up with the drawing
const out = (stream) => ({ batched: (text) => postMessage({ type: "out", stream, text }) });
// Called from Python's input(): ask the page for a line and wait for it.
self.askInput = (prompt) => new Promise((resolve) => {
  answer = resolve;
  postMessage({ type: "input", prompt });
});
// turtle.py sends drawing steps to the page, and can wait for the page to finish drawing them.
self.turtleSend = (json) => postMessage({ type: "turtle", ops: JSON.parse(json) });
self.turtleNote = (text) => postMessage({ type: "out", stream: "info", text });
self.turtleWait = (pending) => new Promise((resolve) => {
  turtleReady = resolve;
  postMessage({ type: "turtleWait", pending });
});
// pygame.py bridge: frame ops, ticks, keyboard/mouse events, sprites and audio.
let pgEvents = [];
let pgWake = null;
self.pgSend = (json) => postMessage({ type: "pg", ops: JSON.parse(json) });
self.pgNote = (text) => postMessage({ type: "out", stream: "info", text });
self.pgLoadImage = (id, b64, mime) => postMessage({ type: "pgImage", id, b64, mime });
self.pgPlaySound = (b64, mime, vol) => postMessage({ type: "pgSound", b64, mime, vol });
self.pgMusic = (cmd, json) => postMessage({ type: "pgMusic", cmd, data: JSON.parse(json || "{}") });
self.pgTakeEvents = () => { const s = JSON.stringify(pgEvents); pgEvents = []; return s; };
self.pgTick = (ms) => new Promise((resolve) => {
  const t = setTimeout(() => { pgWake = null; resolve(); }, Math.max(0, ms));
  pgWake = () => { clearTimeout(t); pgWake = null; resolve(); };
});
// Keys, clicks and timers for turtle. Python takes them when it waits for the drawing; once the
// program has ended with handlers set up, the worker stays "listening" and runs them itself.
let turtleEvents = [];
let timers = [];
let listening = false;
let bye = false;
let chain = Promise.resolve();
self.turtleTakeEvents = () => { const s = JSON.stringify(turtleEvents); turtleEvents = []; return s; };
self.turtleTimer = (id, ms) => { timers.push(setTimeout(() => queueTurtle({ type: "timer", id }), ms)); };
self.turtleBye = () => { bye = true; };
self.turtleListen = () => postMessage({ type: "turtleListen" });
self.turtleEventsOn = (on) => postMessage({ type: "turtleEvents", on: !!on });
const queueTurtle = (ev) => {
  turtleEvents.push(ev);
  if (listening) chain = chain.then(handleEvents);
};
const TURTLE = "import sys\\n_t = sys.modules.get('turtle')\\n";
const wantsEvents = () => {
  try { return py.runPython(TURTLE + "_t is not None and _t._wants_events()") === true; } catch { return false; }
};
async function handleEvents() {
  if (!listening) return;
  try { await py.runPythonAsync(TURTLE + "if _t is not None: _t._poll()"); }
  catch (err) { showError(err); }
  flushTurtle();
  if (bye || !wantsEvents()) stopListening(true);
}
function stopListening(done) {
  listening = false;
  timers.forEach(clearTimeout);
  timers = [];
  turtleEvents = [];
  if (done) postMessage({ type: "done" });
}
// Hide Pyodide's own frames: keep the traceback from the student's code onwards.
function showError(err) {
  const msg = String(err && err.message || err);
  if (msg.includes("SystemExit")) return;
  const start = msg.indexOf('File "<exec>"');
  postMessage({ type: "out", stream: "error", text: start > 0 ? "Traceback (most recent call last):\\n  " + msg.slice(start) : msg });
}
// input() pauses the program (like a terminal) in browsers with JSPI (Chrome, Edge).
// Elsewhere it reads the lines typed in the answers box before Run.
const SETUP = [
  "import builtins, sys",
  "from pyodide.ffi import can_run_sync, run_sync",
  "from js import askInput",
  "def _input(prompt=''):",
  "    _t = sys.modules.get('turtle')",
  "    if _t is not None and hasattr(_t, '_wait'): _t._wait(0)",
  "    sys.stdout.flush()",
  "    sys.stderr.flush()",
  "    return run_sync(askInput(str(prompt)))",
  "if can_run_sync(): builtins.input = _input",
  "can_run_sync()",
].join("\\n");
// Send any drawing steps still waiting in turtle's buffer.
const flushTurtle = () => {
  try { py.runPython("import sys\\n_t = sys.modules.get('turtle')\\nif _t is not None and hasattr(_t, '_flush'): _t._flush()"); } catch {}
};
onmessage = async (e) => {
  if (e.data.type === "stdin") {
    if (answer) { const r = answer; answer = null; r(e.data.text); }
    return;
  }
  if (e.data.type === "turtleReady") {
    if (turtleReady) { const r = turtleReady; turtleReady = null; r(); }
    return;
  }
  if (e.data.type === "turtleEvent") {
    queueTurtle(e.data.ev);
    return;
  }
  if (e.data.type === "pgEvent") {
    pgEvents.push(e.data.ev);
    return;
  }
  // Stop while listening: end without throwing Python away (the host terminates us otherwise).
  if (e.data.type === "halt") {
    if (pgWake) { pgEvents.push({ type: "quit" }); pgWake(); }
    if (listening) { stopListening(false); postMessage({ type: "halted" }); }
    return;
  }
  stopListening(false);
  pgEvents = [];
  bye = false;
  const { code, stdin, files, assets, turtle, pygame } = e.data;
  try {
    if (!py) {
      postMessage({ type: "status", text: "Loading Python (about 10 MB, only the first time)…" });
      // The download can fail on a flaky connection: try up to three times.
      for (let attempt = 1; ; attempt++) {
        try { py = await loadPyodide({ indexURL: "${PYODIDE}" }); break; }
        catch (err) {
          if (attempt === 3) throw new Error("Couldn't download Python. Check your connection and press Run again.");
          postMessage({ type: "status", text: "Download hiccup, trying again…" });
          await new Promise((r) => setTimeout(r, 1500 * attempt));
        }
      }
      postMessage({ type: "status", text: "Running…" });
    }
    if (!py._codeshareReady) {
      try { interactive = !!(await py.runPythonAsync(SETUP)); } catch { interactive = false; }
      py._codeshareReady = true;
      postMessage({ type: "mode", interactive });
    }
    py.setStdout(out("log"));
    py.setStderr(out("error"));
    const lines = stdin === "" ? [] : stdin.split("\\n");
    let i = 0;
    py.setStdin({ stdin: () => (i < lines.length ? lines[i++] : undefined) });
    // The room's or playground's other text files and binary assets (images, audio, data).
    const writeFile = (name, data) => {
      const full = "/home/pyodide/" + name;
      const slash = full.lastIndexOf("/");
      if (slash > "/home/pyodide".length) py.FS.mkdirTree(full.slice(0, slash));
      py.FS.writeFile(full, data);
    };
    for (const f of files) writeFile(f.name, f.text);
    for (const a of assets || []) writeFile(a.name, new Uint8Array(a.bytes));
    const names = files.filter((f) => f.name.endsWith(".py")).map((f) => f.name.slice(0, -3).replace(/\\//g, "."));
    py.globals.set("_room_modules", py.toPy(names));
    py.runPython("import sys\\nfor _m in _room_modules: sys.modules.pop(_m, None)");
    // Our browser turtle and pygame engines, fresh for every run.
    py.FS.mkdirTree("/codeshare");
    py.FS.writeFile("/codeshare/turtle.py", turtle);
    py.FS.writeFile("/codeshare/pygame.py", pygame);
    py.runPython("import sys\\nif '/codeshare' not in sys.path: sys.path.insert(0, '/codeshare')\\nfor _k in [k for k in sys.modules if k == 'turtle' or k == 'pygame' or k.startswith('pygame.')]: sys.modules.pop(_k, None)");
    await py.loadPackagesFromImports(code);
    const globals = py.globals.get("dict")();
    globals.set("__name__", "__main__");
    // Not interactive: say where to type answers instead of a bare EOFError.
    try {
      await py.runPythonAsync(code, { globals });
    } catch (err) {
      flushTurtle();
      if (!interactive && String(err && err.message).includes("EOFError")) {
        postMessage({ type: "out", stream: "info", text: "This browser can't pause for input(). Type your answers in the Answers box (one per line) and press Run again, or use Chrome or Edge." });
      }
      throw err;
    }
    flushTurtle();
    globals.destroy();
    // Keys, clicks or timers set up: keep the program alive (like turtle's window) until Stop.
    if (!bye && wantsEvents()) {
      listening = true;
      if (turtleEvents.length) chain = chain.then(handleEvents);
      return;
    }
  } catch (err) {
    showError(err);
  }
  postMessage({ type: "done" });
};`;

const HOST = `<!doctype html><meta charset="utf-8"><script>
const make = (src) => new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
const send = (m) => parent.postMessage({ __run: 1, ...m }, "*");
let js = null, py = null, cpp = null;
const wire = (w) => {
  w.onmessage = (e) => { if (e.data.type !== "halted") send(e.data); };
  w.onerror = (e) => { e.preventDefault(); send({ type: "out", stream: "error", text: e.message || "Worker error" }); send({ type: "done" }); };
  return w;
};
onmessage = (e) => {
  if (e.source !== parent) return;
  const m = e.data;
  if (m.type === "js") { js && js.terminate(); js = wire(make(${JSON.stringify(JS_WORKER)})); js.postMessage(m); }
  if (m.type === "cpp") { cpp && cpp.terminate(); cpp = wire(make(m.cppBundle)); cpp.postMessage(m); }
  if (m.type === "py") { py = py || wire(make(${JSON.stringify(PY_WORKER)})); py.postMessage(m); }
  if ((m.type === "stdin" || m.type === "turtleReady" || m.type === "turtleEvent" || m.type === "pgEvent") && py) py.postMessage(m);
  if (m.type === "stop") {
    js && js.terminate();
    js = null;
    cpp && cpp.terminate();
    cpp = null;
    if (!py) return send({ type: "done", stopped: true });
    // A program that's only listening for keys, or a Pygame loop that sees QUIT, can stop politely
    // and keep Python loaded; one that's still busy after 250 ms is terminated. Finish as soon as it
    // has stopped: a timer left running would kill whatever is run next.
    const w = py;
    const finish = () => {
      clearTimeout(timer);
      w.removeEventListener("message", onEnd);
      send({ type: "done", stopped: true });
    };
    const onEnd = (ev) => { if (ev.data && (ev.data.type === "halted" || ev.data.type === "done")) finish(); };
    const timer = setTimeout(() => {
      w.terminate();
      if (py === w) py = null;
      finish();
    }, 250);
    w.addEventListener("message", onEnd);
    w.postMessage({ type: "halt" });
  }
};
send({ type: "ready" });
</script>`;

/** One hidden sandboxed iframe per editor, created on first run. */
export class Runner {
  private frame: HTMLIFrameElement | null = null;
  private ready: Promise<void> | null = null;
  private onEvent: (e: RunEvent) => void;
  private listener = (e: MessageEvent) => {
    if (!this.frame || e.source !== this.frame.contentWindow || !e.data?.__run || e.data.type === "ready") return;
    this.onEvent(e.data as RunEvent);
  };

  constructor(onEvent: (e: RunEvent) => void) {
    this.onEvent = onEvent;
    addEventListener("message", this.listener);
  }

  private host() {
    if (this.ready) return this.ready;
    const frame = document.createElement("iframe");
    frame.sandbox.add("allow-scripts");
    frame.style.display = "none";
    frame.title = "Code runner";
    this.ready = new Promise<void>((resolve) => {
      const onReady = (e: MessageEvent) => {
        if (e.source === frame.contentWindow && e.data?.type === "ready") {
          removeEventListener("message", onReady);
          resolve();
        }
      };
      addEventListener("message", onReady);
    });
    frame.srcdoc = HOST;
    document.body.append(frame);
    this.frame = frame;
    return this.ready;
  }

  async run(kind: "js" | "py" | "cpp", code: string, stdin: string, files: RunFile[], assets: RunAsset[] = []) {
    await this.host();
    if (kind === "cpp") {
      const { default: cppBundle } = await import("virtual:cpp-worker-source");
      this.frame!.contentWindow!.postMessage({ type: "cpp", code, stdin, files, cppBundle }, "*");
      return;
    }
    this.frame!.contentWindow!.postMessage({ type: kind, code, stdin, files, assets, turtle: TURTLE_PY, pygame: PYGAME_PY }, "*");
  }

  /** Answer a paused input() call. */
  sendInput(text: string) {
    this.frame?.contentWindow?.postMessage({ type: "stdin", text }, "*");
  }

  /** A key, click or drag on the turtle drawing. */
  turtleEvent(ev: TurtleInput) {
    this.frame?.contentWindow?.postMessage({ type: "turtleEvent", ev }, "*");
  }

  /** A key or mouse event on the Pygame canvas. */
  pgEvent(ev: PygameInput) {
    this.frame?.contentWindow?.postMessage({ type: "pgEvent", ev }, "*");
  }

  /** The page has drawn enough: let a waiting turtle program carry on. */
  turtleReady() {
    this.frame?.contentWindow?.postMessage({ type: "turtleReady" }, "*");
  }

  async stop() {
    if (!this.frame) return;
    await this.host();
    this.frame.contentWindow!.postMessage({ type: "stop" }, "*");
  }

  destroy() {
    removeEventListener("message", this.listener);
    this.frame?.remove();
    this.frame = null;
    this.ready = null;
  }
}

export function runKind(name: string): "js" | "py" | "cpp" | "html" | "md" | null {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (["js", "mjs", "cjs"].includes(ext)) return "js";
  if (ext === "py") return "py";
  if (["cpp", "cc", "cxx", "c"].includes(ext)) return "cpp";
  if (["html", "htm"].includes(ext)) return "html";
  if (["md", "markdown"].includes(ext)) return "md";
  return null;
}
