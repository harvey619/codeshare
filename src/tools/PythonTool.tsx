import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { basicSetup } from "codemirror";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { python } from "@codemirror/lang-python";
import { EDITOR_THEMES, editorThemeExtension, isValidEditorTheme, type EditorThemeId } from "./editorThemes";
import { editorFontSize, setEditorFontSize } from "../editorFontSize";
import { Runner, type OutLine, type RunEvent } from "../run/runner";
import { downloadBlob, useStored } from "./util";
import { openCodeInRoom, takeHandoffPythonProject } from "./handoff";
import Output from "../run/Output";
import TurtleStage from "../run/TurtleStage";
import { TurtleView } from "../run/turtleView";
import PygameStage from "../run/PygameStage";
import { PygameView } from "../run/pygameView";
import { PY_EXAMPLES } from "./pyExamples";
import { CheatSheet, ExamplesMenu, SplitHandle } from "./pyParts";
import { formatBytes } from "./lib";
import {
  MAX_PY_ASSETS,
  MAX_PY_ASSET_BYTES,
  MAX_PY_FILES,
  MAX_PY_TOTAL_ASSETS,
  cleanProjectFileName,
  exportProjectZip,
  isTextFile,
  loadLocalAssets,
  loadLocalTextProject,
  saveLocalAssets,
  saveLocalTextProject,
  saveWorkspaceCloud,
  type CloudSession,
  type PyAsset,
  type PyTextFile,
} from "./pyProject";
import PySyncDialog from "./PySyncDialog";

const CLOUD_USER_KEY = "tools.python.cloudUser";

export default function PythonTool() {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const runner = useRef<Runner | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const initialProj = useMemo(() => loadLocalTextProject(), []);
  const [files, setFiles] = useState<PyTextFile[]>(initialProj.files);
  const [active, setActive] = useState<string>(initialProj.active);
  const [assets, setAssets] = useState<PyAsset[]>([]);
  const [assetError, setAssetError] = useState<string | null>(null);

  const filesRef = useRef(files);
  const activeRef = useRef(active);
  const assetsRef = useRef(assets);
  useEffect(() => { filesRef.current = files; }, [files]);
  useEffect(() => { activeRef.current = active; }, [active]);
  useEffect(() => { assetsRef.current = assets; }, [assets]);

  const [splitSaved, setSplitSaved] = useStored("tools.python.split", "0.5");
  const split = Number(splitSaved) || 0.5;
  const [cheat, setCheat] = useStored("tools.python.cheat", "");
  const [zoomSaved, setZoomSaved] = useStored("tools.python.zoom", "15");
  const zoom = Math.max(12, Math.min(36, Number(zoomSaved) || 15));
  const [themeSaved, setThemeSaved] = useStored("tools.editorTheme", "auto");
  const editorTheme: EditorThemeId = isValidEditorTheme(themeSaved) ? themeSaved : "auto";
  const editorThemeRef = useRef<EditorThemeId>(editorTheme);
  useEffect(() => { editorThemeRef.current = editorTheme; }, [editorTheme]);
  const [dragging, setDragging] = useState(false);

  // Student cloud save slot (username + PIN, kept in memory/sessionStorage only).
  const [cloud, setCloud] = useState<CloudSession | null>(() => {
    try {
      const raw = sessionStorage.getItem(CLOUD_USER_KEY);
      return raw ? (JSON.parse(raw) as CloudSession) : null;
    } catch {
      return null;
    }
  });
  const [syncOpen, setSyncOpen] = useState(false);
  const [savingCloud, setSavingCloud] = useState(false);
  const [cloudNote, setCloudNote] = useState<string | null>(null);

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

  const pg = useRef<PygameView | null>(null);
  const [pgOn, setPgOn] = useState<PygameView | null>(null);
  const getPg = useCallback(() => (pg.current ??= new PygameView((ev) => runner.current?.pgEvent(ev))), []);

  const langComp = useRef(new Compartment());
  const themeComp = useRef(new Compartment());

  const switchTab = useCallback((name: string, nextFiles?: PyTextFile[]) => {
    const list = nextFiles ?? filesRef.current;
    const target = list.find((f) => f.name === name) ?? list[0];
    if (!target) return;
    activeRef.current = target.name;
    setActive(target.name);
    const editor = view.current;
    if (editor) {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: target.content },
        effects: langComp.current.reconfigure(target.name.endsWith(".py") ? python() : []),
      });
    }
  }, []);

  // Persist text files locally on every change.
  useEffect(() => {
    saveLocalTextProject(files, active);
  }, [files, active]);

  // Load persisted binary assets from IndexedDB once (or a handed-off project from /admin).
  useEffect(() => {
    let activeLoad = true;
    takeHandoffPythonProject().then((proj) => {
      if (!activeLoad) return;
      if (proj && proj.files.length > 0) {
        const nextAssets = proj.assets.map((a) => ({ name: a.name, mime: a.mime, bytes: new Uint8Array(a.bytes) }));
        setFiles(proj.files);
        setAssets(nextAssets);
        saveLocalAssets(nextAssets);
        switchTab(proj.files[0].name, proj.files);
        if (proj.label) {
          setCloudNote(`Inspecting ${proj.label} (local copy)`);
          setTimeout(() => setCloudNote(null), 5000);
        }
        return;
      }
      loadLocalAssets().then((loaded) => {
        if (activeLoad && loaded.length > 0) setAssets(loaded);
      });
    });
    return () => {
      activeLoad = false;
    };
  }, [switchTab]);

  const updateAssets = useCallback((next: PyAsset[]) => {
    setAssets(next);
    saveLocalAssets(next);
  }, []);

  // Asset thumbnail URLs (cleaned up automatically).
  const assetUrls = useMemo(
    () =>
      assets.map((a) =>
        a.mime.startsWith("image/") ? URL.createObjectURL(new Blob([a.bytes.slice().buffer], { type: a.mime })) : null,
      ),
    [assets],
  );
  useEffect(() => () => assetUrls.forEach((u) => u && URL.revokeObjectURL(u)), [assetUrls]);

  useEffect(() => {
    const isDark = () => document.documentElement.dataset.theme !== "light";
    const startDoc = filesRef.current.find((f) => f.name === activeRef.current)?.content ?? filesRef.current[0]?.content ?? "";
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: startDoc,
        extensions: [
          basicSetup,
          keymap.of([indentWithTab]),
          langComp.current.of(activeRef.current.endsWith(".py") ? python() : []),
          EditorView.contentAttributes.of({ "aria-label": "Python code editor" }),
          themeComp.current.of(editorThemeExtension(editorThemeRef.current, isDark())),
          editorFontSize(zoom),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            const text = u.state.doc.toString();
            const cur = activeRef.current;
            setFiles((prev) => prev.map((f) => (f.name === cur ? { ...f, content: text } : f)));
          }),
        ],
      }),
    });
    view.current = editor;
    const observer = new MutationObserver(() => {
      editor.dispatch({ effects: themeComp.current.reconfigure(editorThemeExtension(editorThemeRef.current, isDark())) });
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      observer.disconnect();
      editor.destroy();
      runner.current?.destroy();
      runner.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setEditorFontSize(view.current, zoom);
  }, [zoom]);

  useEffect(() => {
    const siteDark = document.documentElement.dataset.theme !== "light";
    view.current?.dispatch({ effects: themeComp.current.reconfigure(editorThemeExtension(editorTheme, siteDark)) });
  }, [editorTheme]);

  const onEvent = useCallback(
    (e: RunEvent) => {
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
      } else if (e.type === "pg") {
        getPg().push(e.ops);
        setPgOn(getPg());
      } else if (e.type === "pgImage") {
        getPg().loadImage(e.id, e.b64, e.mime);
      } else if (e.type === "pgSound") {
        getPg().playSound(e.b64, e.mime, e.vol);
      } else if (e.type === "pgMusic") {
        getPg().music(e.cmd, e.data);
      } else {
        if (e.stopped) pg.current?.stopAudio();
        setRunning(false);
        setWaiting(null);
        setStatus(e.stopped ? "Stopped." : null);
      }
    },
    [getTurtle, getPg],
  );

  function replaceActiveCode(code: string) {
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
    if (!isExample && !confirm(`Replace ${activeRef.current} with the "${ex.name}" example?`)) return;
    if (!activeRef.current.endsWith(".py")) {
      const pyTab = filesRef.current.find((f) => f.name.endsWith(".py"));
      if (pyTab) switchTab(pyTab.name);
    }
    replaceActiveCode(ex.code);
  }

  function addTab() {
    if (filesRef.current.length >= MAX_PY_FILES) return;
    const raw = prompt("New file name (e.g. helpers.py, levels.json, words.txt)", `module${filesRef.current.length + 1}.py`);
    if (raw === null) return;
    const name = cleanProjectFileName(raw);
    if (!name) return;
    if (filesRef.current.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
      alert(`There's already a file called ${name}.`);
      return;
    }
    const next = [...filesRef.current, { name, content: "" }];
    setFiles(next);
    switchTab(name, next);
  }

  function renameTab(oldName: string) {
    const raw = prompt("Rename file", oldName);
    if (raw === null) return;
    const name = cleanProjectFileName(raw);
    if (!name || name === oldName) return;
    if (filesRef.current.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
      alert(`There's already a file called ${name}.`);
      return;
    }
    const next = filesRef.current.map((f) => (f.name === oldName ? { ...f, name } : f));
    setFiles(next);
    if (activeRef.current === oldName) switchTab(name, next);
  }

  function deleteTab(name: string) {
    if (filesRef.current.length < 2) return;
    if (!confirm(`Delete ${name}?`)) return;
    const next = filesRef.current.filter((f) => f.name !== name);
    setFiles(next);
    if (activeRef.current === name) switchTab(next[0].name, next);
  }

  async function addDroppedFiles(list: File[]) {
    if (!list.length) return;
    setAssetError(null);
    let nextFiles = [...filesRef.current];
    let nextAssets = [...assetsRef.current];
    let openName: string | null = null;

    for (const file of list) {
      const name = cleanProjectFileName(file.name);
      if (!name) continue;
      if (isTextFile(file)) {
        const content = await file.text();
        const idx = nextFiles.findIndex((f) => f.name.toLowerCase() === name.toLowerCase());
        if (idx !== -1) nextFiles[idx] = { name: nextFiles[idx].name, content };
        else if (nextFiles.length < MAX_PY_FILES) nextFiles.push({ name, content });
        else setAssetError(`Up to ${MAX_PY_FILES} code/text files per project.`);
        openName = idx !== -1 ? nextFiles[idx].name : name;
      } else {
        if (file.size > MAX_PY_ASSET_BYTES) {
          setAssetError(`${file.name} is over ${MAX_PY_ASSET_BYTES / 1e6} MB.`);
          continue;
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const existingIdx = nextAssets.findIndex((a) => a.name.toLowerCase() === name.toLowerCase());
        const otherBytes = nextAssets.reduce((sum, a, i) => (i === existingIdx ? sum : sum + a.bytes.byteLength), 0);
        if (otherBytes + bytes.byteLength > MAX_PY_TOTAL_ASSETS) {
          setAssetError(`Project assets are over ${MAX_PY_TOTAL_ASSETS / 1e6} MB total.`);
          continue;
        }
        const entry: PyAsset = { name, mime: file.type || "application/octet-stream", bytes };
        if (existingIdx !== -1) nextAssets[existingIdx] = entry;
        else if (nextAssets.length < MAX_PY_ASSETS) nextAssets.push(entry);
        else setAssetError(`Up to ${MAX_PY_ASSETS} image/sound assets per project.`);
      }
    }

    setFiles(nextFiles);
    updateAssets(nextAssets);
    if (openName) switchTab(openName, nextFiles);
  }

  function run() {
    runner.current ??= new Runner(onEvent);
    setLines([]);
    turtle.current?.reset();
    setTurtleOn(null);
    pg.current?.reset();
    setPgOn(null);
    setWaiting(null);
    setRunning(true);
    setStatus("Running…");

    // Run the active .py file, or main.py if viewing a data file (.json/.txt).
    const allFiles = filesRef.current;
    const entry =
      allFiles.find((f) => f.name === activeRef.current && f.name.endsWith(".py")) ??
      allFiles.find((f) => f.name === "main.py") ??
      allFiles.find((f) => f.name.endsWith(".py")) ??
      allFiles[0];
    const code = entry?.name === activeRef.current ? (view.current?.state.doc.toString() ?? entry.content) : (entry?.content ?? "");
    const others = allFiles
      .filter((f) => f.name !== entry?.name)
      .map((f) => ({ name: f.name, text: f.name === activeRef.current ? (view.current?.state.doc.toString() ?? f.content) : f.content }));
    const runAssets = assetsRef.current.map((a) => ({ name: a.name, bytes: a.bytes.slice().buffer }));
    runner.current.run("py", code, stdin, others, runAssets);
  }
  const runRef = useRef(run);
  useEffect(() => { runRef.current = run; });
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

  async function saveCloudNow() {
    if (!cloud) return setSyncOpen(true);
    setSavingCloud(true);
    setCloudNote(null);
    try {
      const updatedAt = await saveWorkspaceCloud(cloud, filesRef.current, assetsRef.current);
      const next = { ...cloud, savedAt: updatedAt };
      setCloud(next);
      try { sessionStorage.setItem(CLOUD_USER_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      setCloudNote("Saved to cloud ✓");
      setTimeout(() => setCloudNote(null), 2500);
    } catch (err) {
      setCloudNote(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSavingCloud(false);
    }
  }

  async function saveCanvasPng() {
    if (pgOn) downloadBlob(await pgOn.toPngBlob(), "pygame-frame.png");
    else if (turtle.current) downloadBlob(await turtle.current.toPngBlob(), "turtle-drawing.png");
  }

  const hasCanvas = Boolean(pgOn || turtleOn);

  return (
    <div className="py-tool">
      <div className="json-bar">
        {running || turtleBusy ? (
          <button
            className="btn stop"
            onClick={() => {
              runner.current?.stop();
              turtle.current?.stop();
              pg.current?.stopAudio();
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
        <select
          value={editorTheme}
          onChange={(e) => setThemeSaved(e.target.value)}
          aria-label="Editor theme"
          title="Code editor theme"
        >
          {EDITOR_THEMES.map((t) => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
        <button className="btn" onClick={() => fileInput.current?.click()} title="Add .py, data, image or sound files">
          + Add files
        </button>
        <input ref={fileInput} type="file" multiple hidden onChange={(e) => { addDroppedFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <button
          className="btn"
          onClick={() => downloadBlob(new Blob([view.current?.state.doc.toString() ?? ""], { type: "text/plain" }), active)}
        >
          Download .py
        </button>
        {(files.length > 1 || assets.length > 0) && (
          <button
            className="btn"
            onClick={() => downloadBlob(new Blob([exportProjectZip(files, assets)], { type: "application/zip" }), `${cloud?.username ?? "python-project"}.zip`)}
          >
            Save .zip
          </button>
        )}
        {hasCanvas && <button className="btn" onClick={saveCanvasPng}>Save PNG</button>}
        <button className="btn" onClick={() => openCodeInRoom(active, view.current?.state.doc.toString() ?? "")} title="Share this file in a new live room">
          Open in room
        </button>
        {cloud ? (
          <>
            <button className="btn primary" disabled={savingCloud} onClick={saveCloudNow}>
              {savingCloud ? "Saving…" : `Save (${cloud.username})`}
            </button>
            <button className="btn small" onClick={() => setSyncOpen(true)} title="Switch username or sign out">
              👤 {cloud.username}
            </button>
          </>
        ) : (
          <button className="btn" onClick={() => setSyncOpen(true)} title="Sign in with a username & PIN to save across computers">
            👤 Sign in / Save
          </button>
        )}
        {cloudNote && <span className="side-note" role="status">{cloudNote}</span>}
      </div>

      <div
        className={`py-split${cheat ? " with-cheat" : ""}`}
        ref={splitBox}
        style={{ "--py-left": `${split}fr`, "--py-right": `${1 - split}fr` } as React.CSSProperties}
      >
        <div
          className={`py-left${dragging ? " drop-over" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            addDroppedFiles([...e.dataTransfer.files]);
          }}
        >
          <div className="tabs py-tabs" role="tablist" aria-label="Project files">
            {files.map((f) => (
              <div key={f.name} className={`tab${f.name === active ? " active" : ""}`}>
                <button
                  role="tab"
                  aria-selected={f.name === active}
                  className="tab-name"
                  onClick={() => switchTab(f.name)}
                  onDoubleClick={() => renameTab(f.name)}
                >
                  {f.name}
                </button>
                {f.name === active && (
                  <>
                    <button className="tab-x" onClick={() => renameTab(f.name)} title="Rename file" aria-label={`Rename ${f.name}`}>✎</button>
                    {files.length > 1 && (
                      <button className="tab-x" onClick={() => deleteTab(f.name)} title="Delete file" aria-label={`Delete ${f.name}`}>✕</button>
                    )}
                  </>
                )}
              </div>
            ))}
            {files.length < MAX_PY_FILES && (
              <button className="tab-add" onClick={addTab} title="New file" aria-label="New file">+</button>
            )}
          </div>

          <div ref={host} className="py-editor" />

          {(assets.length > 0 || assetError) && (
            <div className="py-assets" aria-label="Project assets">
              <div className="py-assets-head">
                <span>Assets ({assets.length}) — load in Python with <code>pygame.image.load("name")</code> or <code>open("name", "rb")</code></span>
                {assetError && <span className="side-note error" role="alert">{assetError}</span>}
              </div>
              <ul className="py-asset-list">
                {assets.map((a, i) => (
                  <li key={a.name} className="py-asset-chip">
                    {assetUrls[i] && <img src={assetUrls[i]!} alt="" />}
                    <span className="file-name" title={a.name}>{a.name}</span>
                    <span className="file-size">{formatBytes(a.bytes.byteLength)}</span>
                    <button
                      className="tab-x"
                      onClick={() => updateAssets(assets.filter((_, j) => j !== i))}
                      aria-label={`Remove ${a.name}`}
                      title={`Remove ${a.name}`}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {interactive === false && (
            <textarea className="stdin" value={stdin} onChange={(e) => setStdin(e.target.value)} rows={1} placeholder="Answers for input(): one per line, typed before you press Run" aria-label="Answers" />
          )}
        </div>
        <SplitHandle ratio={split} onChange={(r) => setSplitSaved(r.toFixed(3))} container={splitBox} />
        <div className={`py-right${hasCanvas ? " with-turtle" : ""}`}>
          {pgOn ? <PygameStage view={pgOn} className="tool" /> : turtleOn && <TurtleStage view={turtleOn} className="tool" />}
          <div className="py-output" aria-label="Output" aria-live="polite">
            <Output
              lines={lines}
              status={status}
              waiting={waiting}
              empty={hasCanvas ? "" : "Output appears here. Runs Python, turtle, pygame, numpy & pandas. Drop .py, images or sounds onto the left pane."}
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

      {syncOpen && (
        <PySyncDialog
          session={cloud}
          files={files}
          assets={assets}
          onSignIn={(next, loaded) => {
            setCloud(next);
            try { sessionStorage.setItem(CLOUD_USER_KEY, JSON.stringify(next)); } catch { /* ignore */ }
            if (loaded) {
              setFiles(loaded.files);
              updateAssets(loaded.assets);
              switchTab(loaded.files[0].name, loaded.files);
              setCloudNote(`Loaded ${next.username}'s project ✓`);
            } else {
              setCloudNote(`Saved as ${next.username} ✓`);
            }
            setTimeout(() => setCloudNote(null), 3000);
          }}
          onSignOut={() => {
            setCloud(null);
            try { sessionStorage.removeItem(CLOUD_USER_KEY); } catch { /* ignore */ }
            setCloudNote("Signed out (local copy kept)");
            setTimeout(() => setCloudNote(null), 2500);
          }}
          onClose={() => setSyncOpen(false)}
        />
      )}
    </div>
  );
}
