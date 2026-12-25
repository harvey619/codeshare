import { useEffect, useRef, useState } from "react";
import { basicSetup } from "codemirror";
import { EditorState, Compartment } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { cpp } from "@codemirror/lang-cpp";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { java } from "@codemirror/lang-java";
import { markdown } from "@codemirror/lang-markdown";
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";
import { yCollab } from "y-codemirror.next";
import { LIMITS } from "../shared/limits";
import {
  MAIN_ID, MAX_TABS, NEW_ROOM_FILE, cleanFileName, dedupeTabs, languageOf, legacyMainName, textKey, withLanguage,
  type FileTab, type Language,
} from "../shared/files";
import { getLocalUser, saveLocalUser } from "./presence";
import { compressImage, deleteUpload, isAcceptedImage, uploadFile, uploadImage, type FileMeta, type ImageMeta } from "./images";
import Sidebar from "./Sidebar";
import Tabs from "./room/Tabs";
import BottomPanel, { type PanelTab } from "./room/BottomPanel";
import HistoryDialog from "./room/HistoryDialog";
import Toolbar, { ZOOM_MAX, ZOOM_MIN, type Other, type Status } from "./room/Toolbar";
import { collectRoomFiles, useRunPanel } from "./room/useRunPanel";
import { useExplain } from "./room/useExplain";
import { parseLineHash } from "./room/lineLink";
import { clickableLinks } from "./room/clickableLinks";
import { buildZip } from "./room/zip";
import { openProjectInRoom, takeRoomSeed } from "./tools/handoff";
import { editorThemeExtension, isValidEditorTheme, type EditorThemeId } from "./tools/editorThemes";
import { editorFontSize, setEditorFontSize } from "./editorFontSize";
import { useStored } from "./tools/util";

const LANG_EXT: Record<Language, () => Extension> = {
  Markdown: () => markdown(),
  JavaScript: () => javascript(),
  TypeScript: () => javascript({ typescript: true }),
  Python: () => python(),
  "C++": () => cpp(),
  HTML: () => html(),
  CSS: () => css(),
  Java: () => java(),
  "Plain text": () => [],
};

const sizeLimit = EditorState.changeFilter.of((tr) => tr.newDoc.length <= LIMITS.docChars);
const readOnlyExt = (ro: boolean): Extension => (ro ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []);

const CLOSE_REASONS: Record<number, string> = {
  1008: "You were sending too fast. Reconnecting…",
  1009: "That change was too large to send.",
  1013: "This room is full (50 people max).",
  4000: "This room expired after 2 weeks without edits.",
  4001: "The teacher ended this session. Refresh the page to rejoin.",
  4002: "The teacher deleted this room. Refresh the page to start fresh.",
};
const FINAL = new Set([4001, 4002]);
const ZOOM_KEY = "codeshare-font-size";

function loadZoom() {
  try {
    const n = Number(localStorage.getItem(ZOOM_KEY));
    return n >= ZOOM_MIN && n <= ZOOM_MAX ? n : 14;
  } catch {
    return 14;
  }
}

type Session = {
  doc: Y.Doc;
  provider: YProvider;
  ytabs: Y.Array<FileTab>;
  ymeta: Y.Map<string>;
  view: EditorView;
  open: (id: string) => void;
};

type Props = {
  /** The room name, or null when opened through a view-only link. */
  room: string | null;
  viewToken?: string;
  dark: boolean;
  onPeopleCount?: (count: number) => void;
};

export default function Editor({ room, viewToken, dark, onPeopleCount }: Props) {
  const readOnly = room === null;
  const apiBase = room ? `/api/rooms/${room}` : `/api/view/${viewToken}`;

  const [themeSaved, setThemeSaved] = useStored("tools.editorTheme", "auto");
  const editorTheme: EditorThemeId = isValidEditorTheme(themeSaved) ? themeSaved : "auto";

  const host = useRef<HTMLDivElement>(null);
  const language = useRef(new Compartment());
  const theme = useRef(new Compartment());
  const readOnlyComp = useRef(new Compartment());
  const session = useRef<Session | null>(null);
  const darkRef = useRef(dark);
  const editorThemeRef = useRef<EditorThemeId>(editorTheme);
  const lockedRef = useRef(false);
  const handRaisedAt = useRef(0);

  const [status, setStatus] = useState<Status>("connecting");
  const [notice, setNotice] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [me, setMe] = useState(getLocalUser);
  const [hand, setHand] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [others, setOthers] = useState<Other[]>([]);
  const [following, setFollowing] = useState<number | null>(null);
  const followingRef = useRef<number | null>(null);

  const [tabs, setTabs] = useState<FileTab[]>([]);
  const [active, setActive] = useState(MAIN_ID);
  const activeRef = useRef(MAIN_ID);
  const tabsRef = useRef<FileTab[]>([]);

  const [images, setImages] = useState<ImageMeta[]>([]);
  const [files, setFiles] = useState<FileMeta[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const uploadRef = useRef<(list: File[]) => void>(() => {});

  const [zoom, setZoom] = useState(loadZoom);
  const zoomRef = useRef(zoom);
  const [historyDoc, setHistoryDoc] = useState<Y.Doc | null>(null);
  const [panel, setPanel] = useState<PanelTab | null>(null);

  const effectiveReadOnly = readOnly || locked;
  const shownTabs = tabs.length ? tabs : [{ id: MAIN_ID, name: NEW_ROOM_FILE }];
  const activeTab = shownTabs.find((t) => t.id === active) ?? shownTabs[0];

  const code = () => session.current?.view.state.doc.toString() ?? "";
  /** The selection, or the whole file when nothing is selected. */
  const selectedCode = () => {
    const state = session.current?.view.state;
    const sel = state?.selection.main;
    return !state || !sel || sel.empty ? code() : state.sliceDoc(sel.from, sel.to);
  };
  const runner = useRunPanel({
    activeTab,
    getCode: code,
    getAllFiles: () => (session.current ? collectRoomFiles(session.current.doc, tabsRef.current) : []),
    setPanel,
  });
  const { explain, explainCode } = useExplain(apiBase, !effectiveReadOnly, setPanel);

  useEffect(() => {
    const doc = new Y.Doc();
    const ymeta = doc.getMap<string>("meta");
    const ytabs = doc.getArray<FileTab>("tabs");
    const undo = new Map<string, Y.UndoManager>();

    const provider = room
      ? new YProvider(location.host, room, doc, { party: "room" })
      : new YProvider(location.host, viewToken!, doc, { party: "view" });
    const awareness = provider.awareness;
    const local = getLocalUser();
    awareness.setLocalStateField("user", { ...local, colorLight: local.color + "33" });

    const firstName = () => {
      const lang = ymeta.get("language");
      if (lang) return legacyMainName(lang);
      return doc.getText("code").length ? legacyMainName(undefined) : NEW_ROOM_FILE;
    };
    const currentTabs = () => {
      const list = dedupeTabs(ytabs.toArray());
      return list.length ? list : [{ id: MAIN_ID, name: firstName() }];
    };
    const nameOf = (id: string) => currentTabs().find((t) => t.id === id)?.name ?? "main.js";

    const makeState = (id: string) => {
      const ytext = doc.getText(textKey(id));
      let undoManager = undo.get(id);
      if (!undoManager) {
        undoManager = new Y.UndoManager(ytext);
        undo.set(id, undoManager);
      }
      return EditorState.create({
        doc: ytext.toString(),
        extensions: [
          basicSetup,
          keymap.of([indentWithTab]),
          sizeLimit,
          EditorView.contentAttributes.of({ "aria-label": `Code editor (${nameOf(id)})` }),
          clickableLinks(),
          language.current.of(LANG_EXT[languageOf(nameOf(id))]()),
          theme.current.of(editorThemeExtension(editorThemeRef.current, darkRef.current)),
          editorFontSize(zoomRef.current),
          readOnlyComp.current.of(readOnlyExt(readOnly || lockedRef.current)),
          yCollab(ytext, awareness, { undoManager }),
        ],
      });
    };

    const view = new EditorView({ parent: host.current!, state: makeState(MAIN_ID) });

    let publishTimer: ReturnType<typeof setTimeout> | null = null;
    const publishView = () => {
      if (publishTimer) return;
      publishTimer = setTimeout(() => {
        publishTimer = null;
        const top = view.lineBlockAtHeight(view.scrollDOM.scrollTop);
        awareness.setLocalStateField("view", { tab: activeRef.current, line: view.state.doc.lineAt(top.from).number });
      }, 200);
    };
    view.scrollDOM.addEventListener("scroll", publishView, { passive: true });

    const open = (id: string) => {
      if (!currentTabs().some((t) => t.id === id)) return;
      activeRef.current = id;
      setActive(id);
      view.setState(makeState(id));
      view.scrollDOM.scrollTop = 0;
      publishView();
    };

    const jumpToHash = () => {
      const target = parseLineHash(location.hash);
      if (!target) return;
      if (target.file) {
        const found = currentTabs().find((t) => t.name.toLowerCase() === target.file!.toLowerCase());
        if (found && found.id !== activeRef.current) open(found.id);
      }
      const total = view.state.doc.lines;
      const fromLine = Math.min(target.start, total);
      const toLine = Math.min(target.end, total);
      const anchor = view.state.doc.line(fromLine).from;
      const head = view.state.doc.line(toLine).to;
      view.dispatch({
        selection: { anchor, head },
        effects: EditorView.scrollIntoView(anchor, { y: "center" }),
      });
    };
    window.addEventListener("hashchange", jumpToHash);

    let lastName = "";
    const syncTabs = () => {
      const list = currentTabs();
      tabsRef.current = list;
      setTabs(list);
      if (!list.some((t) => t.id === activeRef.current)) {
        open(list[0].id);
      } else {
        const name = nameOf(activeRef.current);
        if (name !== lastName) {
          view.dispatch({ effects: language.current.reconfigure(LANG_EXT[languageOf(name)]()) });
        }
      }
      lastName = nameOf(activeRef.current);
    };

    const syncMeta = () => {
      syncTabs();
      const isLocked = ymeta.get("locked") === "1";
      if (isLocked !== lockedRef.current) {
        lockedRef.current = isLocked;
        setLocked(isLocked);
        view.dispatch({ effects: readOnlyComp.current.reconfigure(readOnlyExt(readOnly || isLocked)) });
      }
      const clearedAt = Number(ymeta.get("handsClearedAt") ?? 0);
      if (clearedAt > 0 && handRaisedAt.current > 0 && clearedAt >= handRaisedAt.current) {
        handRaisedAt.current = 0;
        setHand(false);
        awareness.setLocalStateField("hand", false);
      }
    };
    ytabs.observe(syncTabs);
    ymeta.observe(syncMeta);
    syncMeta();

    provider.on("synced", () => {
      syncMeta();
      const seed = room ? takeRoomSeed(room) : null;
      if (!readOnly && !lockedRef.current && ytabs.length === 0) {
        if (seed && seed.length > 0) {
          doc.transact(() => {
            seed.forEach((f, idx) => {
              const id = idx === 0 ? MAIN_ID : Math.random().toString(36).slice(2, 10);
              ytabs.push([{ id, name: f.name }]);
              const text = doc.getText(textKey(id));
              if (text.length === 0 && f.content) text.insert(0, f.content);
            });
          });
        } else {
          ytabs.push([{ id: MAIN_ID, name: firstName() }]);
        }
      }
      jumpToHash();
    });

    let lastFollow = "";
    const onAwareness = () => {
      const list: Other[] = [];
      awareness.getStates().forEach((state, id) => {
        if (id === awareness.clientID || !state.user) return;
        list.push({
          ...state.user,
          id,
          hand: !!state.hand,
          presenting: !!state.presenting,
          tab: state.view?.tab,
          line: state.view?.line,
        });
      });
      list.sort((a, b) => Number(b.hand) - Number(a.hand));
      setOthers(list);

      const target = followingRef.current;
      if (target === null) return;
      const them = list.find((o) => o.id === target);
      if (!them) {
        followingRef.current = null;
        setFollowing(null);
        return;
      }
      if (!them.tab || !them.line) return;
      const key = `${them.tab}:${them.line}`;
      if (key === lastFollow && them.tab === activeRef.current) return;
      lastFollow = key;
      if (them.tab !== activeRef.current) open(them.tab);
      const line = Math.min(them.line, view.state.doc.lines);
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.line(line).from, { y: "start" }) });
    };
    awareness.on("change", onAwareness);

    provider.on("status", ({ status }: { status: string }) => {
      setStatus(status === "connected" ? "live" : status === "connecting" ? "connecting" : "offline");
    });
    provider.on("connection-close", (event: CloseEvent | null) => {
      const reason = event && CLOSE_REASONS[event.code];
      if (reason) setNotice(reason);
      if (event && FINAL.has(event.code)) provider.disconnect();
    });
    provider.on("custom-message", (message: string) => {
      if (message === "too-large") setNotice("This room is too large to save. Delete some content.");
    });

    const yimages = doc.getArray<ImageMeta>("images");
    const updateImages = () => setImages(yimages.toArray());
    yimages.observe(updateImages);
    const yfiles = doc.getArray<FileMeta>("files");
    const updateFiles = () => setFiles(yfiles.toArray());
    yfiles.observe(updateFiles);

    async function upload(list: File[]) {
      if (list.length === 0 || !room || lockedRef.current) return;
      setUploadError(null);
      setUploading("Uploading…");
      try {
        for (const file of list) {
          setUploading(`Uploading ${file.name || "file"}…`);
          if (isAcceptedImage(file)) {
            const { blob, w, h } = await compressImage(file, LIMITS.imageBytes);
            await uploadImage(room, blob, { name: file.name || "pasted image", w, h });
          } else {
            if (file.size > LIMITS.fileBytes) throw new Error(`${file.name} is over ${LIMITS.fileBytes / 1e6} MB`);
            const label = file.name || "file";
            await uploadFile(room, file, (f) => setUploading(`Uploading ${label}… ${Math.round(f * 100)}%`));
          }
        }
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : "Upload failed");
      } finally {
        setUploading(null);
      }
    }
    uploadRef.current = upload;

    const onPaste = (e: ClipboardEvent) => {
      const list = [...(e.clipboardData?.files ?? [])];
      if (list.length === 0 || readOnly || lockedRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      upload(list);
    };
    let dragDepth = 0;
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    const onDragEnter = (e: DragEvent) => {
      if (readOnly || lockedRef.current || !hasFiles(e)) return;
      e.preventDefault();
      if (++dragDepth === 1) setDraggingFiles(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (readOnly || lockedRef.current || !hasFiles(e)) return;
      if (--dragDepth <= 0) {
        dragDepth = 0;
        setDraggingFiles(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      dragDepth = 0;
      setDraggingFiles(false);
      const list = [...(e.dataTransfer?.files ?? [])];
      if (list.length === 0 || readOnly || lockedRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      upload(list);
    };
    const onDragOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };

    document.addEventListener("paste", onPaste, true);
    document.addEventListener("dragenter", onDragEnter, true);
    document.addEventListener("dragleave", onDragLeave, true);
    document.addEventListener("drop", onDrop, true);
    document.addEventListener("dragover", onDragOver);

    session.current = { doc, provider, ytabs, ymeta, view, open };

    return () => {
      session.current = null;
      if (publishTimer) clearTimeout(publishTimer);
      window.removeEventListener("hashchange", jumpToHash);
      ytabs.unobserve(syncTabs);
      ymeta.unobserve(syncMeta);
      yimages.unobserve(updateImages);
      yfiles.unobserve(updateFiles);
      document.removeEventListener("paste", onPaste, true);
      document.removeEventListener("dragenter", onDragEnter, true);
      document.removeEventListener("dragleave", onDragLeave, true);
      document.removeEventListener("drop", onDrop, true);
      document.removeEventListener("dragover", onDragOver);
      awareness.off("change", onAwareness);
      view.destroy();
      provider.destroy();
      setTimeout(() => provider.disconnect(), 0);
      doc.destroy();
      activeRef.current = MAIN_ID;
      lockedRef.current = false;
    };
  }, [room, viewToken, readOnly]);

  useEffect(() => {
    darkRef.current = dark;
    editorThemeRef.current = editorTheme;
    session.current?.view.dispatch({ effects: theme.current.reconfigure(editorThemeExtension(editorTheme, dark)) });
  }, [dark, editorTheme]);

  useEffect(() => {
    onPeopleCount?.(1 + others.length);
  }, [others.length, onPeopleCount]);

  useEffect(() => {
    try {
      localStorage.setItem(ZOOM_KEY, String(zoom));
    } catch {
      // not remembered in private mode
    }
    zoomRef.current = zoom;
    setEditorFontSize(session.current?.view, zoom);
  }, [zoom]);

  // ---- tabs ----

  function replaceTab(id: string, next: FileTab) {
    const s = session.current;
    if (!s || effectiveReadOnly) return;
    const index = s.ytabs.toArray().findIndex((t) => t.id === id);
    s.doc.transact(() => {
      if (index === -1) s.ytabs.push([next]);
      else {
        s.ytabs.delete(index, 1);
        s.ytabs.insert(index, [next]);
      }
    });
  }

  function askName(current: string, takenBy: string | null) {
    const raw = prompt("File name (for example app.js, style.css, main.py)", current);
    if (raw === null) return null;
    const name = cleanFileName(raw);
    if (!name) return null;
    if (tabsRef.current.some((t) => t.name.toLowerCase() === name.toLowerCase() && t.id !== takenBy)) {
      alert(`There's already a file called ${name}.`);
      return null;
    }
    return name;
  }

  function addTab() {
    const s = session.current;
    if (!s || effectiveReadOnly || tabsRef.current.length >= MAX_TABS) return;
    const name = askName(`file${tabsRef.current.length + 1}.js`, null);
    if (!name) return;
    const id = Math.random().toString(36).slice(2, 10);
    s.ytabs.push([{ id, name }]);
    s.open(id);
  }

  function renameTab(id: string) {
    if (effectiveReadOnly) return;
    const tab = tabsRef.current.find((t) => t.id === id);
    if (!tab) return;
    const name = askName(tab.name, id);
    if (name && name !== tab.name) replaceTab(id, { id, name });
  }

  function deleteTab(id: string) {
    const s = session.current;
    const tab = tabsRef.current.find((t) => t.id === id);
    if (!s || effectiveReadOnly || !tab || tabsRef.current.length < 2) return;
    if (!confirm(`Delete ${tab.name} for everyone? (History can bring it back.)`)) return;
    const index = s.ytabs.toArray().findIndex((t) => t.id === id);
    s.doc.transact(() => {
      if (index !== -1) s.ytabs.delete(index, 1);
      const text = s.doc.getText(textKey(id));
      text.delete(0, text.length);
    });
  }

  function download() {
    const url = URL.createObjectURL(new Blob([code()], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = activeTab.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadZip() {
    const s = session.current;
    if (!s) return;
    const entries = collectRoomFiles(s.doc, shownTabs).map((f) => ({ name: f.name, content: f.text }));
    const url = URL.createObjectURL(new Blob([buildZip(entries)], { type: "application/zip" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${room ?? "codeshare"}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function rename() {
    const name = prompt("Your name", me.name)?.trim().slice(0, 30);
    if (!name) return;
    const user = { ...me, name };
    saveLocalUser(user);
    setMe(user);
    session.current?.provider.awareness.setLocalStateField("user", { ...user, colorLight: user.color + "33" });
  }

  function follow(id: number | null) {
    followingRef.current = id;
    setFollowing(id);
    session.current?.provider.awareness.setLocalStateField("following", id);
  }

  function forkRoom() {
    const s = session.current;
    if (!s) return;
    const all = collectRoomFiles(s.doc, shownTabs).map((f) => ({ name: f.name, content: f.text }));
    openProjectInRoom(all);
  }

  return (
    <>
      <Toolbar
        activeTab={activeTab}
        tabCount={shownTabs.length}
        readOnly={readOnly}
        locked={locked}
        kind={runner.kind}
        running={runner.running}
        turtleBusy={runner.turtleBusy}
        zoom={zoom}
        setZoom={setZoom}
        editorTheme={editorTheme}
        onEditorTheme={(t) => setThemeSaved(t)}
        codeCopied={codeCopied}
        explainBusy={!!explain?.busy}
        hand={hand}
        presenting={presenting}
        status={status}
        notice={notice}
        onDismissNotice={() => setNotice(null)}
        me={me}
        others={others}
        following={following}
        onLanguage={(lang) => replaceTab(activeTab.id, { id: activeTab.id, name: withLanguage(activeTab.name, lang) })}
        onRun={runner.run}
        onStop={runner.stop}
        onCopy={async () => {
          await navigator.clipboard.writeText(code());
          setCodeCopied(true);
          setTimeout(() => setCodeCopied(false), 1500);
        }}
        onDownload={download}
        onDownloadZip={downloadZip}
        onFork={forkRoom}
        onHistory={() => setHistoryDoc(session.current?.doc ?? null)}
        onExplain={() => void explainCode(selectedCode(), activeTab.name)}
        onToggleHand={() => {
          const next = !hand;
          handRaisedAt.current = next ? Date.now() : 0;
          session.current?.provider.awareness.setLocalStateField("hand", next);
          setHand(next);
        }}
        onClearHands={() => {
          const now = Date.now();
          handRaisedAt.current = 0;
          setHand(false);
          session.current?.provider.awareness.setLocalStateField("hand", false);
          session.current?.ymeta.set("handsClearedAt", String(now));
        }}
        onTogglePresenting={() => {
          const next = !presenting;
          setPresenting(next);
          session.current?.provider.awareness.setLocalStateField("presenting", next);
        }}
        onRename={rename}
        onFollow={follow}
      />
      <div className={`workspace${draggingFiles ? " dragging" : ""}`}>
        {draggingFiles && (
          <div className="drop-overlay" aria-hidden="true">
            <span>Drop images or files to share with this room</span>
          </div>
        )}
        <div className="main">
          <Tabs
            tabs={shownTabs}
            active={activeTab.id}
            readOnly={effectiveReadOnly}
            onOpen={(id) => session.current?.open(id)}
            onAdd={addTab}
            onRename={renameTab}
            onDelete={deleteTab}
          />
          <div ref={host} className="editor" />
          {panel && (
            <BottomPanel
              tab={panel}
              onTab={setPanel}
              onClose={() => setPanel(null)}
              lines={runner.lines}
              status={runner.runStatus}
              stdin={runner.stdin}
              showAnswers={runner.kind === "js" || runner.kind === "cpp" || (runner.kind === "py" && runner.pyInteractive === false)}
              waiting={runner.waiting}
              onAnswer={runner.answer}
              setStdin={runner.setStdin}
              preview={runner.preview}
              onPreviewLog={runner.addLine}
              explain={explain}
              canExplain={!effectiveReadOnly}
              onAsk={(question) => explainCode(selectedCode(), activeTab.name, question)}
              turtle={runner.turtleOn}
              pygame={runner.pgOn}
            />
          )}
        </div>
        <Sidebar
          base={apiBase}
          readOnly={effectiveReadOnly}
          images={images}
          files={files}
          error={uploadError}
          busy={uploading}
          onPick={(list) => uploadRef.current(list)}
          onDelete={async (kind, id) => {
            if (!room) return;
            setUploadError(null);
            try {
              await deleteUpload(room, kind, id);
            } catch (err) {
              setUploadError(err instanceof Error ? err.message : "Couldn't remove upload");
            }
          }}
        />
      </div>
      {historyDoc && room && <HistoryDialog room={room} doc={historyDoc} onClose={() => setHistoryDoc(null)} />}
    </>
  );
}
