import { useEffect, useRef, useState } from "react";
import type { OutLine } from "../run/runner";
import { Markdown } from "./markdown";
import Output from "../run/Output";
import TurtleStage from "../run/TurtleStage";
import type { TurtleView } from "../run/turtleView";
import PygameStage from "../run/PygameStage";
import type { PygameView } from "../run/pygameView";

export type PanelTab = "output" | "preview" | "explain";

type Props = {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  onClose: () => void;
  lines: OutLine[];
  status: string | null;
  stdin: string;
  setStdin: (s: string) => void;
  /** Show the answers box (JavaScript prompt(), or Python in browsers that can't pause). */
  showAnswers: boolean;
  waiting: { prompt: string } | null;
  onAnswer: (text: string) => void;
  preview: { html: string; key: number } | null;
  onPreviewLog: (line: OutLine) => void;
  explain: { text: string; busy: boolean; error: string | null } | null;
  canExplain: boolean;
  /** Set once a Python program has used turtle or pygame. */
  turtle: TurtleView | null;
  pygame?: PygameView | null;
};

export default function BottomPanel(p: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { onPreviewLog } = p;
  // Turtle drawings need room: the panel opens tall when there's one.
  const [big, setBig] = useState(true);

  // Console output from the HTML preview (a sandboxed iframe) arrives as messages.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data?.__run || e.data.type !== "out") return;
      onPreviewLog({ stream: e.data.stream, text: String(e.data.text) });
    };
    addEventListener("message", onMessage);
    return () => removeEventListener("message", onMessage);
  }, [onPreviewLog]);

  const tabs: [PanelTab, string][] = [["output", "Output"]];
  if (p.preview) tabs.push(["preview", "Preview"]);
  if (p.canExplain || p.explain) tabs.push(["explain", "Explain"]);

  const hasCanvas = Boolean(p.turtle || p.pygame);

  return (
    <section className={`panel${big && hasCanvas ? " big" : ""}`} aria-label="Run output">
      <div className="panel-head">
        {tabs.map(([id, label]) => (
          <button key={id} className={`panel-tab${p.tab === id ? " active" : ""}`} onClick={() => p.onTab(id)}>
            {label}
            {id === "output" && p.lines.length > 0 && <span className="count">{p.lines.length}</span>}
          </button>
        ))}
        {hasCanvas && p.tab === "output" && (
          <button className="tab-x panel-size" onClick={() => setBig((b) => !b)} aria-pressed={big} title={big ? "Smaller drawing" : "Bigger drawing"}>
            {big ? "Smaller" : "Bigger"}
          </button>
        )}
        <button className="tab-x panel-close" onClick={p.onClose} title="Close panel" aria-label="Close panel">✕</button>
      </div>

      {p.tab === "output" && (
        <div className={`panel-body output${hasCanvas ? " with-turtle" : ""}`}>
          {p.pygame ? <PygameStage view={p.pygame} /> : p.turtle && <TurtleStage view={p.turtle} />}
          <div className="out-text">
          <Output lines={p.lines} status={p.status} waiting={p.waiting} onAnswer={p.onAnswer} empty={hasCanvas ? "" : "Nothing printed yet. Press Run."} />
          {p.showAnswers && (
            <textarea
              className="stdin"
              value={p.stdin}
              onChange={(e) => p.setStdin(e.target.value)}
              rows={1}
              placeholder="Answers for prompt() / input(): one per line, typed before you press Run"
              aria-label="Answers"
            />
          )}
          </div>
        </div>
      )}

      {/* Kept mounted so switching tabs doesn't restart the page. */}
      {p.preview && (
        <iframe
          key={p.preview.key}
          ref={frame}
          className="panel-body preview"
          style={{ display: p.tab === "preview" ? "block" : "none" }}
          title="Page preview"
          sandbox="allow-scripts allow-modals allow-forms allow-popups allow-popups-to-escape-sandbox"
          srcDoc={p.preview.html}
        />
      )}

      {p.tab === "explain" && (
        <div className="panel-body explain">
          {p.explain?.error && <p className="side-note error">{p.explain.error}</p>}
          {p.explain?.text && <Markdown text={p.explain.text} />}
          {p.explain?.busy && <p className="side-note">{p.explain.text ? "…" : "Thinking…"}</p>}
          {!p.explain && <p className="side-note">Select some code (or none, for the whole file) and press Explain.</p>}
          {p.explain && !p.explain.busy && p.explain.text && (
            <p className="side-note">Written by an AI model. It can be wrong, so check it against the code.</p>
          )}
        </div>
      )}
    </section>
  );
}
