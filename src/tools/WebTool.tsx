import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { basicSetup } from "codemirror";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { html as htmlLang } from "@codemirror/lang-html";
import { css as cssLang } from "@codemirror/lang-css";
import { javascript } from "@codemirror/lang-javascript";
import { buildZip } from "../../shared/zip";
import { CAPTURE } from "../run/buildHtml";
import type { OutLine } from "../run/runner";
import { downloadBlob, useStored } from "./util";
import { openProjectInRoom, takeHandoffWebProject } from "./handoff";
import { WEB_TEMPLATES } from "./webTemplates";
import { EDITOR_THEMES, editorThemeExtension, isValidEditorTheme, type EditorThemeId } from "./editorThemes";
import { editorFontSize, setEditorFontSize } from "../editorFontSize";
import { saveWorkspaceCloud, type CloudSession, type PyTextFile } from "./pyProject";
import PySyncDialog from "./PySyncDialog";

type TabId = "html" | "css" | "js";
type Viewport = "full" | "desktop" | "tablet" | "phone";

const TABS: { id: TabId; file: string; dot: string }[] = [
  { id: "html", file: "index.html", dot: "#ff6b4a" },
  { id: "css", file: "style.css", dot: "#22d3ee" },
  { id: "js", file: "script.js", dot: "#facc15" },
];

const VIEWPORTS: { id: Viewport; label: string; w: number | null; h: number | null }[] = [
  { id: "full", label: "Full", w: null, h: null },
  { id: "desktop", label: "1024", w: 1024, h: 680 },
  { id: "tablet", label: "768", w: 768, h: 680 },
  { id: "phone", label: "390", w: 390, h: 680 },
];

const STORE_KEY = "tools.web.project.v1";
const WEB_CLOUD_KEY = "tools.web.cloudUser";

type WebDoc = { html: string; css: string; js: string };
type ConsoleRow = OutLine & { id: number; time: string };

function loadSaved(): WebDoc {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<WebDoc>;
      if (typeof p.html === "string" && typeof p.css === "string" && typeof p.js === "string") {
        return { html: p.html, css: p.css, js: p.js };
      }
    }
  } catch {
    // storage disabled
  }
  const t = WEB_TEMPLATES[0];
  return { html: t.html, css: t.css, js: t.js };
}

function assembleDocument(doc: WebDoc, capture: boolean): string {
  const safeJs = doc.js.replace(/<\/script>/gi, "<\\/script>");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${capture ? CAPTURE : ""}
<style>
${doc.css}
</style>
</head>
<body>
${doc.html}
<script>
${safeJs}
</script>
</body>
</html>`;
}

function langFor(tab: TabId) {
  if (tab === "html") return htmlLang();
  if (tab === "css") return cssLang();
  return javascript();
}

export default function WebTool() {
  const initial = useMemo(() => loadSaved(), []);
  const [doc, setDoc] = useState<WebDoc>(initial);
  const [tab, setTab] = useState<TabId>("html");
  const [viewport, setViewport] = useState<Viewport>("full");
  const [autoRun, setAutoRun] = useState(true);
  const [previewHtml, setPreviewHtml] = useState(() => assembleDocument(initial, true));
  const [previewKey, setPreviewKey] = useState(0);
  const [renderMs, setRenderMs] = useState(1);
  const [logs, setLogs] = useState<ConsoleRow[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [splitSaved, setSplitSaved] = useStored("tools.web.split", "0.46");
  const split = Math.min(0.78, Math.max(0.22, Number(splitSaved) || 0.46));
  const [zoomSaved, setZoomSaved] = useStored("tools.web.zoom", "14");
  const zoom = Math.max(12, Math.min(28, Number(zoomSaved) || 14));
  const [themeSaved, setThemeSaved] = useStored("tools.editorTheme", "auto");
  const editorTheme: EditorThemeId = isValidEditorTheme(themeSaved) ? themeSaved : "auto";
  const editorThemeRef = useRef<EditorThemeId>(editorTheme);
  useEffect(() => { editorThemeRef.current = editorTheme; }, [editorTheme]);

  const [cloud, setCloud] = useState<CloudSession | null>(() => {
    try {
      const raw = sessionStorage.getItem(WEB_CLOUD_KEY);
      return raw ? (JSON.parse(raw) as CloudSession) : null;
    } catch {
      return null;
    }
  });
  const [syncOpen, setSyncOpen] = useState(false);
  const [savingCloud, setSavingCloud] = useState(false);
  const [cloudNote, setCloudNote] = useState<string | null>(null);

  const docRef = useRef(doc);
  const tabRef = useRef(tab);
  useEffect(() => { docRef.current = doc; }, [doc]);
  useEffect(() => { tabRef.current = tab; }, [tab]);

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const langComp = useRef(new Compartment());
  const themeComp = useRef(new Compartment());
  const splitBox = useRef<HTMLDivElement>(null);
  const stageWrap = useRef<HTMLDivElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const menuBox = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const nextLogId = useRef(1);

  const runPreview = useCallback((source?: WebDoc) => {
    const start = performance.now();
    const target = source ?? docRef.current;
    setLogs([]);
    setPreviewHtml(assembleDocument(target, true));
    setPreviewKey((k) => k + 1);
    setRenderMs(Math.max(1, Math.round(performance.now() - start)));
  }, []);

  // Persist to localStorage.
  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(doc));
    } catch {
      // ignore
    }
  }, [doc]);

  // Debounced live preview when Auto-run is enabled.
  useEffect(() => {
    if (!autoRun) return;
    const t = setTimeout(() => runPreview(doc), 240);
    return () => clearTimeout(t);
  }, [doc, autoRun, runPreview]);

  // Receive console output from the sandboxed preview iframe.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframe.current?.contentWindow || !e.data?.__run || e.data.type !== "out") return;
      const stream = e.data.stream as OutLine["stream"];
      const time = new Date().toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
      setLogs((prev) => [...prev.slice(-199), { id: nextLogId.current++, stream, text: String(e.data.text), time }]);
      if (stream === "error") setConsoleOpen(true);
    };
    addEventListener("message", onMessage);
    return () => removeEventListener("message", onMessage);
  }, []);

  // Close template menu on outside click / Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => !menuBox.current?.contains(e.target as Node) && setMenuOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // Mount CodeMirror 6 with live light/dark sync.
  useEffect(() => {
    const isDark = () => document.documentElement.dataset.theme !== "light";
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: docRef.current[tabRef.current],
        extensions: [
          basicSetup,
          EditorView.lineWrapping,
          keymap.of([indentWithTab]),
          langComp.current.of(langFor(tabRef.current)),
          themeComp.current.of(editorThemeExtension(editorThemeRef.current, isDark())),
          editorFontSize(zoom),
          EditorView.contentAttributes.of({ "aria-label": "Web playground code editor" }),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            const val = u.state.doc.toString();
            const cur = tabRef.current;
            setDoc((prev) => ({ ...prev, [cur]: val }));
          }),
        ],
      }),
    });
    view.current = editor;
    const obs = new MutationObserver(() => {
      editor.dispatch({ effects: themeComp.current.reconfigure(editorThemeExtension(editorThemeRef.current, isDark())) });
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      obs.disconnect();
      editor.destroy();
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

  // Accept handed-off Web project from /admin inspect.
  useEffect(() => {
    takeHandoffWebProject().then((proj) => {
      if (!proj) return;
      const next = { html: proj.html, css: proj.css, js: proj.js };
      setDoc(next);
      docRef.current = next;
      const editor = view.current;
      if (editor) {
        editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: next[tabRef.current] } });
      }
      runPreview(next);
      if (proj.label) {
        setCloudNote(`Inspecting ${proj.label} (local copy)`);
        setTimeout(() => setCloudNote(null), 5000);
      }
    });
  }, [runPreview]);

  // Ctrl/Cmd + Enter triggers manual Run.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        runPreview();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [runPreview]);

  function switchTab(next: TabId, nextDoc?: WebDoc) {
    tabRef.current = next;
    setTab(next);
    const editor = view.current;
    const source = nextDoc ?? docRef.current;
    if (editor) {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: source[next] },
        effects: langComp.current.reconfigure(langFor(next)),
      });
    }
  }

  function pickTemplate(id: string) {
    const t = WEB_TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    setMenuOpen(false);
    const next = { html: t.html, css: t.css, js: t.js };
    setDoc(next);
    switchTab(tabRef.current, next);
    runPreview(next);
  }

  async function loadDroppedFiles(list: File[]) {
    if (!list.length) return;
    const next = { ...docRef.current };
    let openTab: TabId | null = null;
    for (const file of list) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      const text = await file.text();
      if (ext === "html" || ext === "htm") { next.html = text; openTab = "html"; }
      else if (ext === "css") { next.css = text; openTab = "css"; }
      else if (ext === "js" || ext === "mjs") { next.js = text; openTab = "js"; }
    }
    if (openTab) {
      setDoc(next);
      switchTab(openTab, next);
      runPreview(next);
    }
  }

  function saveZip() {
    const indexWithLinks = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Web Project</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
${doc.html}
  <script src="script.js"></script>
</body>
</html>
`;
    const zip = buildZip([
      { name: "index.html", content: indexWithLinks },
      { name: "style.css", content: doc.css },
      { name: "script.js", content: doc.js },
    ]);
    downloadBlob(new Blob([zip], { type: "application/zip" }), "web-project.zip");
  }

  function openNewTab() {
    const blob = new Blob([assembleDocument(doc, false)], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  function startResize(e: React.PointerEvent<HTMLDivElement>) {
    const el = splitBox.current;
    if (!el || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const rect = el.getBoundingClientRect();
    document.body.classList.add("py-resizing");
    const move = (ev: PointerEvent) => {
      const next = Math.min(0.78, Math.max(0.22, (ev.clientX - rect.left) / rect.width));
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

  const vp = VIEWPORTS.find((v) => v.id === viewport)!;
  const errorCount = logs.filter((l) => l.stream === "error").length;

  const filesFor = (d: WebDoc): PyTextFile[] => [
    { name: "index.html", content: d.html },
    { name: "style.css", content: d.css },
    { name: "script.js", content: d.js },
  ];

  async function saveCloudNow() {
    if (!cloud) return setSyncOpen(true);
    setSavingCloud(true);
    setCloudNote(null);
    try {
      const updatedAt = await saveWorkspaceCloud(cloud, filesFor(docRef.current), [], "web");
      const next = { ...cloud, savedAt: updatedAt };
      setCloud(next);
      try { sessionStorage.setItem(WEB_CLOUD_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      setCloudNote("Saved to cloud ✓");
      setTimeout(() => setCloudNote(null), 2500);
    } catch (err) {
      setCloudNote(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSavingCloud(false);
    }
  }

  return (
    <div className="web-studio">
      <div className="web-bar">
        <div className="web-bar-group">
          <span className={`web-live-pill${autoRun ? " on" : ""}`}>
            <span className="web-pulse" aria-hidden="true" />
            {autoRun ? `LIVE · ${renderMs}ms` : "MANUAL"}
          </span>
          <button className="btn small run" onClick={() => runPreview()} title="Run preview (Ctrl/Cmd + Enter)">
            ▶ Run
          </button>
          <label className="web-toggle">
            <input type="checkbox" checked={autoRun} onChange={(e) => setAutoRun(e.target.checked)} /> Auto
          </label>

          <div className="py-menu" ref={menuBox}>
            <button className={`btn small${menuOpen ? " active" : ""}`} aria-expanded={menuOpen} aria-haspopup="true" onClick={() => setMenuOpen((o) => !o)}>
              ✦ Templates ▾
            </button>
            {menuOpen && (
              <div className="py-menu-panel" role="group" aria-label="Templates">
                <section>
                  <h3>Starter templates</h3>
                  <div className="py-example-grid">
                    {WEB_TEMPLATES.map((t) => (
                      <button key={t.id} className="py-example" onClick={() => pickTemplate(t.id)}>
                        <span className="py-example-icon" aria-hidden="true">{t.icon}</span>
                        <span className="py-example-text">
                          <strong>{t.name}</strong>
                          <small>{t.blurb}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>

        <div className="web-bar-group">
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
          <button className="btn small" onClick={() => fileInput.current?.click()} title="Open .html, .css or .js files">Open</button>
          <input ref={fileInput} type="file" multiple accept=".html,.htm,.css,.js,.mjs" hidden onChange={(e) => { loadDroppedFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
          <button className="btn small" onClick={() => downloadBlob(new Blob([assembleDocument(doc, false)], { type: "text/html" }), "index.html")}>
            Save .html
          </button>
          <button className="btn small" onClick={saveZip}>Save .zip</button>
          <button
            className="btn small"
            onClick={() => openProjectInRoom([
              { name: "index.html", content: doc.html },
              { name: "style.css", content: doc.css },
              { name: "script.js", content: doc.js },
            ])}
            title="Share all 3 files in a new live collaborative room"
          >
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
      </div>

      <div
        className="web-split"
        ref={splitBox}
        style={{ "--web-left": `${split}fr`, "--web-right": `${1 - split}fr` } as React.CSSProperties}
      >
        <section
          className={`web-pane web-code-pane${dragging ? " drop-over" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            loadDroppedFiles([...e.dataTransfer.files]);
          }}
        >
          <div className="web-pane-head" role="tablist" aria-label="Web files">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                className={`web-file-tab${tab === t.id ? " active" : ""}`}
                onClick={() => switchTab(t.id)}
              >
                <span className="web-file-dot" style={{ background: t.dot }} aria-hidden="true" />
                {t.file}
              </button>
            ))}
            <span className="web-char-count">{doc[tab].length.toLocaleString()} chars</span>
          </div>
          <div ref={host} className="web-editor" />
        </section>

        <div
          className="py-divider"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize editor and preview"
          aria-valuenow={Math.round(split * 100)}
          tabIndex={0}
          title="Drag to resize. Double-click to reset."
          onDoubleClick={() => setSplitSaved("0.46")}
          onPointerDown={startResize}
        >
          <span aria-hidden="true" />
        </div>

        <section className="web-pane web-preview-pane" ref={stageWrap}>
          <div className="web-pane-head web-preview-head">
            <div className="web-dots" aria-hidden="true">
              <span /><span /><span />
            </div>
            <span className="web-url-pill">preview://index.html</span>
            <div className="seg web-vp-seg" role="group" aria-label="Viewport size">
              {VIEWPORTS.map((v) => (
                <button
                  key={v.id}
                  className={viewport === v.id ? "active" : ""}
                  aria-pressed={viewport === v.id}
                  onClick={() => setViewport(v.id)}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <div className="web-preview-actions">
              <button className="btn small" onClick={() => runPreview()} title="Reload preview" aria-label="Reload preview">↻</button>
              <button className="btn small" onClick={openNewTab} title="Open preview in a new browser tab">↗</button>
              <button
                className="btn small"
                onClick={() => (document.fullscreenElement ? document.exitFullscreen?.() : stageWrap.current?.requestFullscreen?.())}
                title="Fullscreen preview"
                aria-label="Fullscreen preview"
              >
                ⛶
              </button>
            </div>
          </div>

          <div className={`web-stage${vp.w ? " framed" : ""}`}>
            <div
              className={`web-frame-shell${vp.w ? " device" : ""}`}
              style={vp.w ? { width: vp.w, maxWidth: "100%", height: vp.h ?? undefined } : undefined}
            >
              {vp.w && <div className="web-device-meta">{vp.w} × {vp.h}</div>}
              <iframe
                key={previewKey}
                ref={iframe}
                className="web-iframe"
                title="Web preview"
                sandbox="allow-scripts allow-modals allow-forms"
                srcDoc={previewHtml}
              />
            </div>
          </div>

          <div className={`web-console${consoleOpen ? " open" : ""}`}>
            <div className="web-console-head">
              <button className="web-console-toggle" onClick={() => setConsoleOpen((o) => !o)} aria-expanded={consoleOpen}>
                Console
                {logs.length > 0 && <span className={`web-console-count${errorCount > 0 ? " err" : ""}`}>{logs.length}</span>}
                <span className="caret" aria-hidden="true">{consoleOpen ? "▾" : "▴"}</span>
              </button>
              {logs.length > 0 && (
                <button className="tab-x" onClick={() => setLogs([])} title="Clear console">Clear</button>
              )}
            </div>
            {consoleOpen && (
              <div className="web-console-body" aria-label="Console output" aria-live="polite">
                {logs.length === 0 ? (
                  <p className="side-note">Console output from <code>console.log()</code> appears here.</p>
                ) : (
                  logs.map((row) => (
                    <div key={row.id} className={`web-log ${row.stream}`}>
                      <span className="web-log-time">{row.time}</span>
                      <span className="web-log-tag">{row.stream}</span>
                      <pre>{row.text}</pre>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {syncOpen && (
        <PySyncDialog
          kind="web"
          session={cloud}
          files={filesFor(doc)}
          assets={[]}
          onSignIn={(next, loaded) => {
            setCloud(next);
            try { sessionStorage.setItem(WEB_CLOUD_KEY, JSON.stringify(next)); } catch { /* ignore */ }
            if (loaded) {
              const byName = (n: string) => loaded.files.find((f) => f.name.toLowerCase() === n)?.content;
              const nextDoc: WebDoc = {
                html: byName("index.html") ?? loaded.files[0]?.content ?? "",
                css: byName("style.css") ?? "",
                js: byName("script.js") ?? "",
              };
              setDoc(nextDoc);
              switchTab(tabRef.current, nextDoc);
              runPreview(nextDoc);
              setCloudNote(`Loaded ${next.username}'s project ✓`);
            } else {
              setCloudNote(`Saved as ${next.username} ✓`);
            }
            setTimeout(() => setCloudNote(null), 3000);
          }}
          onSignOut={() => {
            setCloud(null);
            try { sessionStorage.removeItem(WEB_CLOUD_KEY); } catch { /* ignore */ }
            setCloudNote("Signed out (local copy kept)");
            setTimeout(() => setCloudNote(null), 2500);
          }}
          onClose={() => setSyncOpen(false)}
        />
      )}
    </div>
  );
}
