import { useCallback, useEffect, useRef, useState } from "react";
import { textKey, type FileTab } from "../../shared/files";
import type * as Y from "yjs";
import { buildHtml } from "../run/buildHtml";
import { Runner, runKind, type OutLine, type RunEvent } from "../run/runner";
import { TurtleView } from "../run/turtleView";
import type { PanelTab } from "./BottomPanel";

const MAX_LINES = 500;

type Params = {
  activeTab: FileTab;
  getCode: () => string;
  getAllFiles: () => { name: string; text: string }[];
  setPanel: (tab: PanelTab | null) => void;
};

export function useRunPanel({ activeTab, getCode, getAllFiles, setPanel }: Params) {
  const [lines, setLines] = useState<OutLine[]>([]);
  const [runStatus, setRunStatus] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [stdin, setStdin] = useState("");
  const [waiting, setWaiting] = useState<{ prompt: string } | null>(null);
  const [pyInteractive, setPyInteractive] = useState<boolean | null>(null);
  const [preview, setPreview] = useState<{ html: string; key: number } | null>(null);

  const runner = useRef<Runner | null>(null);
  const turtle = useRef<TurtleView | null>(null);
  const [turtleOn, setTurtleOn] = useState<TurtleView | null>(null);
  const [turtleBusy, setTurtleBusy] = useState(false);
  const getTurtle = useCallback(
    () => (turtle.current ??= new TurtleView(setTurtleBusy, (ev) => runner.current?.turtleEvent(ev))),
    [],
  );

  const kind = runKind(activeTab.name);

  useEffect(() => () => runner.current?.destroy(), []);

  const addLine = useCallback((line: OutLine) => {
    setLines((prev) => (prev.length >= MAX_LINES ? [...prev.slice(1), line] : [...prev, line]));
  }, []);

  const onRunEvent = useCallback(
    (e: RunEvent) => {
      if (e.type === "out") addLine({ stream: e.stream, text: e.text });
      else if (e.type === "status") setRunStatus(e.text);
      else if (e.type === "input") setWaiting({ prompt: e.prompt });
      else if (e.type === "mode") setPyInteractive(e.interactive);
      else if (e.type === "turtle") {
        const view = getTurtle();
        view.push(e.ops);
        setTurtleOn(view);
      } else if (e.type === "turtleWait") getTurtle().whenPending(e.pending).then(() => runner.current?.turtleReady());
      else if (e.type === "turtleListen") getTurtle().focus();
      else if (e.type === "turtleEvents") {
        const view = getTurtle();
        view.setListening(e.on);
        setTurtleOn(view);
      } else {
        setRunning(false);
        setWaiting(null);
        setRunStatus(e.stopped ? "Stopped." : null);
      }
    },
    [addLine, getTurtle],
  );

  function run() {
    if (!kind) return;
    const all = getAllFiles();
    const mine = getCode();
    const rest = all.filter((f) => f.name !== activeTab.name);
    setLines([]);
    turtle.current?.reset();
    setTurtleOn(null);
    if (kind === "md") {
      setRunStatus(null);
      setPanel("preview");
      import("../run/markdownPage").then(({ markdownPage }) =>
        setPreview((p) => ({ html: markdownPage(mine), key: (p?.key ?? 0) + 1 })),
      );
      return;
    }
    if (kind === "html") {
      setRunStatus(null);
      setPreview((p) => ({ html: buildHtml(mine, rest), key: (p?.key ?? 0) + 1 }));
      setPanel("preview");
      return;
    }
    runner.current ??= new Runner(onRunEvent);
    setWaiting(null);
    setRunning(true);
    setRunStatus("Running…");
    setPanel("output");
    runner.current.run(kind, mine, stdin, rest);
  }

  function stop() {
    runner.current?.stop();
    turtle.current?.stop();
  }

  function answer(text: string) {
    addLine({ stream: "input", text: (waiting?.prompt ?? "") + text });
    setWaiting(null);
    runner.current?.sendInput(text);
  }

  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });

  // Ctrl/Cmd + Enter runs the current file.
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

  return {
    kind,
    lines,
    addLine,
    runStatus,
    running,
    turtleOn,
    turtleBusy,
    stdin,
    setStdin,
    waiting,
    pyInteractive,
    preview,
    run,
    stop,
    answer,
  };
}

export function collectRoomFiles(doc: Y.Doc, tabs: FileTab[]) {
  return tabs.map((t) => ({ name: t.name, text: doc.getText(textKey(t.id)).toString() }));
}
