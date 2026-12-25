import { useCallback, useEffect, useRef, useState } from "react";
import { basicSetup } from "codemirror";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { cpp } from "@codemirror/lang-cpp";
import { Runner, type OutLine, type RunEvent } from "../run/runner";
import Output from "../run/Output";
import { CPP_CHEATSHEET, CPP_EXAMPLES } from "./cppExamples";
import { EDITOR_THEMES, editorThemeExtension, isValidEditorTheme, type EditorThemeId } from "./editorThemes";
import { editorFontSize, setEditorFontSize } from "../editorFontSize";
import {
  cleanProjectFileName,
  saveWorkspaceCloud,
  type CloudSession,
  type PyTextFile,
} from "./pyProject";
import PySyncDialog from "./PySyncDialog";
import { downloadBlob, useStored } from "./util";
import { openProjectInRoom, takeHandoffCppProject } from "./handoff";

const MAX_LINES = 500;
const CPP_STORAGE_KEY = "tools.cpp.project.v1";
const CPP_CLOUD_KEY = "tools.cpp.cloudUser";

type CppStored = { files: PyTextFile[]; active: string; stdin: string };

function loadSaved(): CppStored {
  try {
    const raw = localStorage.getItem(CPP_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CppStored>;
      if (Array.isArray(parsed.files) && parsed.files.length > 0) {
        const files = parsed.files.filter((f): f is PyTextFile => Boolean(f && typeof f.name === "string" && typeof f.content === "string"));
        if (files.length > 0) {
          const active = typeof parsed.active === "string" && files.some((f) => f.name === parsed.active) ? parsed.active : files[0].name;
          return { files, active, stdin: typeof parsed.stdin === "string" ? parsed.stdin : "" };
        }
      }
    }
  } catch {
    // ignore
  }
  const ex = CPP_EXAMPLES[0];
  return { files: ex.files.map((f) => ({ ...f })), active: ex.files[0].name, stdin: ex.stdin };
}

function saveLocal(state: CppStored) {
  try {
    localStorage.setItem(CPP_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

function loadCloud(): CloudSession | null {
  try {
    const raw = sessionStorage.getItem(CPP_CLOUD_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<CloudSession>;
    return p.username && p.pin ? { username: p.username, pin: p.pin, savedAt: p.savedAt ?? null } : null;
  } catch {
    return null;
  }
}

const siteDark = () => document.documentElement.dataset.theme === "dark";

export default function CppTool() {
  const [initial] = useState(loadSaved);
  const [files, setFiles] = useState<PyTextFile[]>(() => initial.files);
  const [active, setActive] = useState<string>(() => initial.active);
  const [stdin, setStdin] = useState<string>(() => initial.stdin);
  const filesRef = useRef(files);
  const activeRef = useRef(active);
  const stdinRef = useRef(stdin);

  const [zoomSaved, setZoomSaved] = useStored("tools.cpp.zoom", "15");
  const zoom = Math.min(28, Math.max(12, Number(zoomSaved) || 15));
  const [splitSaved, setSplitSaved] = useStored("tools.cpp.split", "0.56");
  const split = Math.min(0.78, Math.max(0.24, Number(splitSaved) || 0.56));
  const [themeSaved, setThemeSaved] = useStored("tools.editorTheme", "auto");
  const editorTheme: EditorThemeId = isValidEditorTheme(themeSaved) ? themeSaved : "auto";
  const [isDark, setIsDark] = useState(siteDark);

  const [lines, setLines] = useState<OutLine[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const [cloud, setCloud] = useState<CloudSession | null>(loadCloud);
  const [syncOpen, setSyncOpen] = useState(false);
  const [savingCloud, setSavingCloud] = useState(false);
  const [cloudNote, setCloudNote] = useState<string | null>(null);

  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const themeComp = useRef(new Compartment());
  const runner = useRef<Runner | null>(null);
  const splitBox = useRef<HTMLDivElement>(null);
  const menuBox = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    filesRef.current = files;
    activeRef.current = active;
    stdinRef.current = stdin;
    saveLocal({ files, active, stdin });
  }, [files, active, stdin]);

  useEffect(() => {
    const obs = new MutationObserver(() => setIsDark(siteDark()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => () => runner.current?.destroy(), []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuBox.current && !menuBox.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const setEditorDoc = useCallback((content: string) => {
    const view = editor.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== content) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: content } });
    }
  }, []);

  const switchTab = useCallback(
    (name: string, nextFiles?: PyTextFile[]) => {
      const list = nextFiles ?? filesRef.current;
      const found = list.find((f) => f.name === name) ?? list[0];
      if (!found) return;
      activeRef.current = found.name;
      setActive(found.name);
      setEditorDoc(found.content);
    },
    [setEditorDoc],
  );

  // Mount CodeMirror once.
  useEffect(() => {
    const initialFile = filesRef.current.find((f) => f.name === activeRef.current) ?? filesRef.current[0];
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initialFile?.content ?? "",
        extensions: [
          basicSetup,
          keymap.of([indentWithTab]),
          cpp(),
          EditorView.contentAttributes.of({ "aria-label": "C++ code editor" }),
          themeComp.current.of(editorThemeExtension(editorTheme, siteDark())),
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
    editor.current = view;
    return () => {
      view.destroy();
      editor.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    editor.current?.dispatch({
      effects: themeComp.current.reconfigure(editorThemeExtension(editorTheme, isDark)),
    });
  }, [editorTheme, isDark]);

  useEffect(() => {
    setEditorFontSize(editor.current, zoom);
  }, [zoom]);

  // Receive student project handoff from /admin.
  useEffect(() => {
    takeHandoffCppProject().then((proj) => {
      if (!proj || proj.files.length === 0) return;
      filesRef.current = proj.files;
      setFiles(proj.files);
      switchTab(proj.files[0].name, proj.files);
      setCloudNote(`Loaded ${proj.label} (read-only preview)`);
    });
  }, [switchTab]);

  const onRunEvent = useCallback((e: RunEvent) => {
    if (e.type === "out") {
      setLines((prev) => (prev.length >= MAX_LINES ? [...prev.slice(1), { stream: e.stream, text: e.text }] : [...prev, { stream: e.stream, text: e.text }]));
    } else if (e.type === "status") {
      setStatus(e.text);
    } else if (e.type === "done") {
      setRunning(false);
      setStatus(e.stopped ? "Stopped." : null);
    }
  }, []);

  const run = useCallback(() => {
    const all = filesRef.current;
    const entry = all.find((f) => f.name === activeRef.current && /\.(cpp|cc|cxx|c)$/i.test(f.name))
      ?? all.find((f) => /\.(cpp|cc|cxx|c)$/i.test(f.name))
      ?? all[0];
    if (!entry) return;
    const rest = all.filter((f) => f.name !== entry.name).map((f) => ({ name: f.name, text: f.content }));
    setLines([]);
    setRunning(true);
    setStatus("Running…");
    runner.current ??= new Runner(onRunEvent);
    void runner.current.run("cpp", entry.content, stdinRef.current, rest);
  }, [onRunEvent]);

  const stop = () => runner.current?.stop();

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

  function addFile() {
    const raw = prompt("New C++ or header file name (e.g. helper.h)", "helper.h");
    if (!raw) return;
    const name = cleanProjectFileName(raw);
    if (!name) return;
    if (filesRef.current.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
      alert(`There's already a file called ${name}.`);
      return;
    }
    const content = name.endsWith(".h") || name.endsWith(".hpp")
      ? `// ${name}\nint helper(int x) {\n    return x * 2;\n}\n`
      : `#include <iostream>\nusing namespace std;\n\nint main() {\n    return 0;\n}\n`;
    const next = [...filesRef.current, { name, content }];
    filesRef.current = next;
    setFiles(next);
    switchTab(name, next);
  }

  function removeFile(name: string) {
    if (filesRef.current.length <= 1) return;
    const next = filesRef.current.filter((f) => f.name !== name);
    filesRef.current = next;
    setFiles(next);
    if (activeRef.current === name) switchTab(next[0].name, next);
  }

  function pickExample(id: string) {
    const ex = CPP_EXAMPLES.find((e) => e.id === id);
    if (!ex) return;
    const nextFiles = ex.files.map((f) => ({ ...f }));
    filesRef.current = nextFiles;
    setFiles(nextFiles);
    setStdin(ex.stdin);
    switchTab(nextFiles[0].name, nextFiles);
    setMenuOpen(false);
    setLines([]);
  }

  async function loadDroppedFiles(list: File[]) {
    const next = [...filesRef.current];
    let lastAdded: string | null = null;
    for (const file of list) {
      if (!/\.(cpp|cc|cxx|c|h|hpp|txt)$/i.test(file.name)) continue;
      const name = cleanProjectFileName(file.name);
      if (!name) continue;
      const content = await file.text();
      const idx = next.findIndex((f) => f.name.toLowerCase() === name.toLowerCase());
      if (idx >= 0) next[idx] = { name: next[idx].name, content };
      else next.push({ name, content });
      lastAdded = name;
    }
    if (lastAdded) {
      filesRef.current = next;
      setFiles(next);
      switchTab(lastAdded, next);
    }
  }

  function startResize(e: React.PointerEvent<HTMLDivElement>) {
    const box = splitBox.current;
    if (!box) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("py-resizing");
    const move = (ev: PointerEvent) => {
      const rect = box.getBoundingClientRect();
      const next = Math.min(0.78, Math.max(0.24, (ev.clientX - rect.left) / rect.width));
      setSplitSaved(next.toFixed(3));
    };
    const up = () => {
      document.body.classList.remove("py-resizing");
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }

  async function saveCloudNow() {
    if (!cloud) return setSyncOpen(true);
    setSavingCloud(true);
    setCloudNote(null);
    try {
      const updatedAt = await saveWorkspaceCloud(cloud, filesRef.current, [], "cpp");
      const next = { ...cloud, savedAt: updatedAt };
      setCloud(next);
      try { sessionStorage.setItem(CPP_CLOUD_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      setCloudNote("Saved to cloud ✓");
      setTimeout(() => setCloudNote(null), 2500);
    } catch (err) {
      setCloudNote(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSavingCloud(false);
    }
  }

  const activeFile = files.find((f) => f.name === active) ?? files[0];

  return (
    <div className="py-tool">
      <div className="json-bar">
        {running ? (
          <button className="btn small stop" onClick={stop}>■ Stop</button>
        ) : (
          <button className="btn small run" onClick={run} title="Run C++ (Ctrl/Cmd + Enter)">▶ Run</button>
        )}

        <div className="py-menu" ref={menuBox}>
          <button className={`btn small${menuOpen ? " active" : ""}`} aria-expanded={menuOpen} aria-haspopup="true" onClick={() => setMenuOpen((o) => !o)}>
            Examples <span className="caret" aria-hidden="true">▾</span>
          </button>
          {menuOpen && (
            <div className="py-menu-panel" role="group" aria-label="C++ examples">
              <section>
                <h3>Starter C++ programs</h3>
                <div className="py-example-grid">
                  {CPP_EXAMPLES.map((ex) => (
                    <button key={ex.id} className="py-example" onClick={() => pickExample(ex.id)}>
                      <span className="py-example-icon" aria-hidden="true">{ex.icon}</span>
                      <span className="py-example-text">
                        <strong>{ex.name}</strong>
                        <small>{ex.blurb}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>

        <button className={`btn small${guideOpen ? " active" : ""}`} aria-pressed={guideOpen} onClick={() => setGuideOpen((o) => !o)}>
          Guide
        </button>

        <span className="zoom">
          <button className="btn small" onClick={() => setZoomSaved(String(Math.max(12, zoom - 2)))} disabled={zoom <= 12} aria-label="Smaller text">A−</button>
          <button className="btn small" onClick={() => setZoomSaved(String(Math.min(28, zoom + 2)))} disabled={zoom >= 28} aria-label="Bigger text">A+</button>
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

        <button className="btn small" onClick={() => fileInput.current?.click()} title="Open .cpp or .h files">Open</button>
        <input ref={fileInput} type="file" multiple accept=".cpp,.cc,.cxx,.c,.h,.hpp,.txt" hidden onChange={(e) => { loadDroppedFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />

        <button
          className="btn small"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(activeFile.content);
              setCopiedCode(true);
              setTimeout(() => setCopiedCode(false), 1500);
            } catch { /* ignore */ }
          }}
        >
          {copiedCode ? "Copied ✓" : "Copy"}
        </button>
        <button className="btn small" onClick={() => downloadBlob(new Blob([activeFile.content], { type: "text/plain" }), activeFile.name)}>
          Save {activeFile.name}
        </button>
        <button className="btn small" onClick={() => openProjectInRoom(files)} title="Open in a live collaborative room">
          Open in room →
        </button>

        {cloud ? (
          <>
            <button className="btn small primary" disabled={savingCloud} onClick={saveCloudNow}>
              {savingCloud ? "Saving…" : `Save (${cloud.username})`}
            </button>
            <button className="btn small" onClick={() => setSyncOpen(true)} title="Switch username or sign out">
              👤 {cloud.username}
            </button>
          </>
        ) : (
          <button className="btn small primary" onClick={() => setSyncOpen(true)} title="Sign in with a username & PIN to save across computers">
            👤 Sign in / Save
          </button>
        )}
        {cloudNote && <span className="side-note" role="status">{cloudNote}</span>}
      </div>

      <div
        ref={splitBox}
        className={`py-split${guideOpen ? " with-cheat" : ""}`}
        style={{ "--py-left": `${split}fr`, "--py-right": `${1 - split}fr` } as React.CSSProperties}
      >
        <div
          className={`py-left${dragging ? " drop-over" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            loadDroppedFiles([...e.dataTransfer.files]);
          }}
        >
          <div className="tabs py-tabs" role="tablist" aria-label="C++ project files">
            {files.map((f) => (
              <div key={f.name} className={`tab${f.name === active ? " active" : ""}`}>
                <button role="tab" aria-selected={f.name === active} className="tab-name" onClick={() => switchTab(f.name)}>
                  {f.name}
                </button>
                {files.length > 1 && (
                  <button className="tab-x" onClick={() => removeFile(f.name)} aria-label={`Close ${f.name}`} title={`Remove ${f.name}`}>
                    ✕
                  </button>
                )}
              </div>
            ))}
            <button className="tab-add" onClick={addFile} title="Add a .h or .cpp file" aria-label="New file">+</button>
          </div>
          <div ref={host} className="py-editor" />
        </div>

        <div
          className="py-divider"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize code and output"
          aria-valuenow={Math.round(split * 100)}
          tabIndex={0}
          title="Drag to resize. Double-click to reset."
          onDoubleClick={() => setSplitSaved("0.56")}
          onPointerDown={startResize}
        >
          <span aria-hidden="true" />
        </div>

        <div className="py-right">
          <div className="cpp-stdin-box">
            <div className="field-head">
              <label htmlFor="cpp-stdin">Program input (<code>cin</code>)</label>
              <span className="side-note">One value per line or space-separated</span>
            </div>
            <textarea
              id="cpp-stdin"
              className="code-area short cpp-stdin"
              value={stdin}
              onChange={(e) => setStdin(e.target.value)}
              rows={3}
              placeholder="Values read by cin >> ..."
            />
          </div>

          <div className="py-output" aria-label="C++ output" aria-live="polite">
            <Output
              lines={lines}
              status={status}
              waiting={null}
              onAnswer={() => {}}
              empty="Press Run (Ctrl/Cmd + Enter) to execute your C++ program."
            />
          </div>
          <p className="side-note">
            Runs 100% locally in your browser (<code>&lt;iostream&gt;</code>, <code>&lt;iomanip&gt;</code>, <code>&lt;cmath&gt;</code>, <code>&lt;cstring&gt;</code>, <code>&lt;cctype&gt;</code>, <code>&lt;cstdio&gt;</code>, <code>&lt;cstdlib&gt;</code>, <code>&lt;ctime&gt;</code>, functions, arrays, pointers &amp; local <code>.h</code> files).
          </p>
        </div>

        {guideOpen && (
          <aside className="py-cheat" aria-label="C++ quick reference">
            <div className="py-cheat-head">
              <div className="py-cheat-tabs">
                <strong style={{ padding: "4px 8px", fontSize: 13 }}>C++ Quick Guide</strong>
              </div>
              <button className="tab-x" onClick={() => setGuideOpen(false)} aria-label="Close guide">✕</button>
            </div>
            <div className="py-cheat-body">
              {CPP_CHEATSHEET.map((g) => (
                <section key={g.title}>
                  <h3>{g.title}</h3>
                  {g.items.map((item) => (
                    <div key={item.note} className="py-cheat-item">
                      <div className="py-cheat-note">
                        <span>{item.note}</span>
                        <button
                          className="py-copy"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(item.code);
                              setCopiedSnippet(item.note);
                              setTimeout(() => setCopiedSnippet(null), 1200);
                            } catch { /* ignore */ }
                          }}
                        >
                          {copiedSnippet === item.note ? "Copied ✓" : "Copy"}
                        </button>
                      </div>
                      <pre>{item.code}</pre>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          </aside>
        )}
      </div>

      {syncOpen && (
        <PySyncDialog
          kind="cpp"
          session={cloud}
          files={files}
          assets={[]}
          onSignIn={(next, loaded) => {
            setCloud(next);
            try { sessionStorage.setItem(CPP_CLOUD_KEY, JSON.stringify(next)); } catch { /* ignore */ }
            if (loaded && loaded.files.length > 0) {
              filesRef.current = loaded.files;
              setFiles(loaded.files);
              switchTab(loaded.files[0].name, loaded.files);
              setCloudNote(`Loaded ${next.username}'s C++ project ✓`);
            } else {
              setCloudNote(`Saved as ${next.username} ✓`);
            }
            setTimeout(() => setCloudNote(null), 3000);
          }}
          onSignOut={() => {
            setCloud(null);
            try { sessionStorage.removeItem(CPP_CLOUD_KEY); } catch { /* ignore */ }
            setCloudNote("Signed out (local copy kept)");
            setTimeout(() => setCloudNote(null), 2500);
          }}
          onClose={() => setSyncOpen(false)}
        />
      )}
    </div>
  );
}
