import { useCallback, useEffect, useRef, useState } from "react";
import { basicSetup } from "codemirror";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { python } from "@codemirror/lang-python";
import { oneDark } from "@codemirror/theme-one-dark";
import { Runner, type OutLine, type RunEvent } from "../run/runner";
import { downloadBlob, useStored } from "./util";
import { openCodeInRoom } from "./handoff";
import Output from "../run/Output";
import TurtleStage from "../run/TurtleStage";
import { TurtleView } from "../run/turtleView";
import { PY_EXAMPLES } from "./pyExamples";
import { CheatSheet, ExamplesMenu, SplitHandle } from "./pyParts";

const SAMPLE = PY_EXAMPLES[0].code;

export default function PythonTool() {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const runner = useRef<Runner | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [saved, setSaved] = useStored("tools.python", SAMPLE);
  const initial = useRef(saved);
  const [splitSaved, setSplitSaved] = useStored("tools.python.split", "0.5");
  const split = Number(splitSaved) || 0.5;
  const [cheat, setCheat] = useStored("tools.python.cheat", "");
  const [zoomSaved, setZoomSaved] = useStored("tools.python.zoom", "15");
  const zoom = Math.max(12, Math.min(36, Number(zoomSaved) || 15));
  const [dragging, setDragging] = useState(false);

  const splitBox = useRef<HTMLDivElement>(null);
  const [stdin, setStdin] = useState("");
  const [lines, setLines] = useState<OutLine[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [waiting, setWaiting] = useState<{ prompt: string } | null>(null);
  const [interactive, setInteractive] = useState<boolean | null>(null);
  const turtle = useRef<TurtleView | null>(null);
  const [turtleOn, setTurtleOn] = useState<TurtleView | null>(null);
  const [turtleBusy, setTurtleBusy] = useState(false);
  const getTurtle = useCallback(() => (turtle.current ??= new TurtleView(setTurtleBusy, (ev) => runner.current?.turtleEvent(ev))), []);

  useEffect(() => {
    const themeComp = new Compartment();
    const isDark = () => document.documentElement.dataset.theme !== "light";
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial.current,
        extensions: [
          basicSetup,
          keymap.of([indentWithTab]),
          python(),
          EditorView.contentAttributes.of({ "aria-label": "Python code editor" }),
          themeComp.of(isDark() ? oneDark : []),
          EditorView.updateListener.of((u) => u.docChanged && setSaved(u.state.doc.toString())),
        ],
      }),
    });
    view.current = editor;
    const observer = new MutationObserver(() => {
      editor.dispatch({ effects: themeComp.reconfigure(isDark() ? oneDark : []) });
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      observer.disconnect();
      editor.destroy();
      runner.current?.destroy();
      runner.current = null;
    };
  }, [setSaved]);

  useEffect(() => {
    view.current?.requestMeasure();
  }, [zoom]);

  const onEvent = useCallback((e: RunEvent) => {
    if (e.type === "out") setLines((prev) => [...prev.slice(-499), { stream: e.stream, text: e.text }]);
    else if (e.type === "status") setStatus(e.text);
    else if (e.type === "input") setWaiting({ prompt: e.prompt });
    else if (e.type === "mode") setInteractive(e.interactive);
    else if (e.type === "turtle") {
      getTurtle().push(e.ops);
      setTurtleOn(getTurtle());
    } else if (e.type === "turtleWait") getTurtle().whenPending(e.pending).then(() => runner.current?.turtleReady());
    else if (e.type === "turtleListen") getTurtle().focus();
    else if (e.type === "turtleEvents") {
      getTurtle().setListening(e.on);
      setTurtleOn(getTurtle());
    } else {
      setRunning(false);
      setWaiting(null);
      setStatus(e.stopped ? "Stopped." : null);
    }
  }, [getTurtle]);

  function replaceCode(code: string) {
    const editor = view.current;
    if (!editor) return;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: code } });
    editor.focus();
  }

  function loadExample(id: string) {
    const ex = PY_EXAMPLES.find((e) => e.id === id);
    const editor = view.current;
    if (!ex || !editor) return;
    const current = editor.state.doc.toString();
    const isExample = !current.trim() || PY_EXAMPLES.some((e) => e.code === current);
    if (!isExample && !confirm(`Replace your code with the "${ex.name}" example?`)) return;
    replaceCode(ex.code);
  }

  async function loadFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    replaceCode(text);
  }

  function run() {
    runner.current ??= new Runner(onEvent);
    setLines([]);
    turtle.current?.reset();
    setTurtleOn(null);
    setWaiting(null);
    setRunning(true);
    setStatus("Running…");
    runner.current.run("py", view.current?.state.doc.toString() ?? "", stdin, []);
  }
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        runRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  async function saveTurtlePng() {
    if (!turtle.current) return;
    downloadBlob(await turtle.current.toPngBlob(), "turtle-drawing.png");
  }

  return (
    <div className="py-tool">
      <div className="json-bar">
        {running || turtleBusy ? (
          <button
            className="btn stop"
            onClick={() => {
              runner.current?.stop();
              turtle.current?.stop();
            }}
          >
            ■ Stop
          </button>
        ) : (
          <button className="btn run" onClick={run} title="Run (Ctrl/Cmd + Enter)">▶ Run</button>
        )}
        <ExamplesMenu onPick={loadExample} />
        <button className={`btn${cheat ? " active" : ""}`} aria-pressed={!!cheat} aria-expanded={!!cheat} onClick={() => setCheat(cheat ? "" : "1")}>
          <span aria-hidden>💡</span> Cheat sheet
        </button>
        <span className="zoom">
          <button className="btn small" onClick={() => setZoomSaved(String(Math.max(12, zoom - 2)))} disabled={zoom <= 12} aria-label="Smaller text" title="Smaller text">A−</button>
          <button className="btn small" onClick={() => setZoomSaved(String(Math.min(36, zoom + 2)))} disabled={zoom >= 36} aria-label="Bigger text" title="Bigger text">A+</button>
        </span>
        <button className="btn" onClick={() => fileInput.current?.click()} title="Open a .py file from your device">Open .py</button>
        <input ref={fileInput} type="file" accept=".py,text/x-python,text/plain" hidden onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ""; }} />
        <button className="btn" onClick={() => downloadBlob(new Blob([view.current?.state.doc.toString() ?? ""], { type: "text/plain" }), "main.py")}>Download .py</button>
        {turtleOn && <button className="btn" onClick={saveTurtlePng}>Save drawing PNG</button>}
        <button className="btn" onClick={() => openCodeInRoom("main.py", view.current?.state.doc.toString() ?? "")} title="Share this code in a new live room">
          Open in room
        </button>
        <span className="side-note">Runs in your browser (turtle, numpy, pandas). Drop a .py file onto the editor to load it.</span>
      </div>
      <div
        className={`py-split${cheat ? " with-cheat" : ""}`}
        ref={splitBox}
        style={{ "--py-left": `${split}fr`, "--py-right": `${1 - split}fr` } as React.CSSProperties}
      >
        <div className="py-left">
          <div
            ref={host}
            className={`py-editor${dragging ? " drop-over" : ""}`}
            style={{ fontSize: zoom }}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              loadFile(e.dataTransfer.files[0]);
            }}
          />
          {interactive === false && (
            <textarea className="stdin" value={stdin} onChange={(e) => setStdin(e.target.value)} rows={1} placeholder="Answers for input(): one per line, typed before you press Run" aria-label="Answers" />
          )}
        </div>
        <SplitHandle ratio={split} onChange={(r) => setSplitSaved(r.toFixed(3))} container={splitBox} />
        <div className={`py-right${turtleOn ? " with-turtle" : ""}`}>
          {turtleOn && <TurtleStage view={turtleOn} className="tool" />}
          <div className="py-output" aria-label="Output" aria-live="polite">
            <Output
              lines={lines}
              status={status}
              waiting={waiting}
              empty={turtleOn ? "" : "Output appears here."}
              onAnswer={(text) => {
                setLines((prev) => [...prev, { stream: "input", text: (waiting?.prompt ?? "") + text }]);
                setWaiting(null);
                runner.current?.sendInput(text);
              }}
            />
          </div>
        </div>
        {cheat && <CheatSheet onClose={() => setCheat("")} />}
      </div>
    </div>
  );
}
