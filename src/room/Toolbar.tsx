import { LANGUAGES, languageOf, type FileTab, type Language } from "../../shared/files";
import { EDITOR_THEMES, type EditorThemeId } from "../tools/editorThemes";
import type { User } from "../presence";

export type Status = "connecting" | "live" | "offline";
export type Other = User & { id: number; hand: boolean; presenting?: boolean; tab?: string; line?: number };

export const ZOOM_MIN = 10;
export const ZOOM_MAX = 64;
const zoomStep = (z: number) => (z < 20 ? 2 : 4);

type Props = {
  activeTab: FileTab;
  tabCount: number;
  readOnly: boolean;
  locked: boolean;
  kind: "js" | "py" | "cpp" | "html" | "md" | null;
  running: boolean;
  turtleBusy: boolean;
  zoom: number;
  setZoom: (fn: (z: number) => number) => void;
  editorTheme: EditorThemeId;
  onEditorTheme: (t: EditorThemeId) => void;
  codeCopied: boolean;
  explainBusy: boolean;
  hand: boolean;
  presenting: boolean;
  status: Status;
  notice: string | null;
  onDismissNotice: () => void;
  me: User;
  others: Other[];
  following: number | null;
  onLanguage: (lang: Language) => void;
  onRun: () => void;
  onStop: () => void;
  onCopy: () => void;
  onDownload: () => void;
  onDownloadZip: () => void;
  onFork: () => void;
  onHistory: () => void;
  onExplain: () => void;
  onToggleHand: () => void;
  onClearHands: () => void;
  onTogglePresenting: () => void;
  onRename: () => void;
  onFollow: (id: number | null) => void;
};

export default function Toolbar(p: Props) {
  const followed = p.others.find((o) => o.id === p.following);
  const presenter = p.others.find((o) => o.presenting && o.id !== p.following);
  const anyHands = p.hand || p.others.some((o) => o.hand);
  const effectiveReadOnly = p.readOnly || p.locked;

  return (
    <div className="toolbar">
      <select
        value={languageOf(p.activeTab.name)}
        onChange={(e) => p.onLanguage(e.target.value as Language)}
        disabled={effectiveReadOnly}
        aria-label="Language"
      >
        {LANGUAGES.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      {p.kind &&
        (p.running || p.turtleBusy ? (
          <button className="btn small stop" onClick={p.onStop}>
            ■ Stop
          </button>
        ) : (
          <button
            className="btn small run"
            onClick={p.onRun}
            title={`${p.kind === "md" ? "Show formatted" : "Run this file"} (Ctrl/Cmd + Enter)`}
          >
            {p.kind === "md" ? "▶ Preview" : "▶ Run"}
          </button>
        ))}
      <div className="room-secondary">
        <span className="zoom">
          <button
            className="btn small"
            onClick={() => p.setZoom((z) => Math.max(ZOOM_MIN, z - zoomStep(z - 1)))}
            disabled={p.zoom <= ZOOM_MIN}
            title="Smaller text"
            aria-label="Smaller text"
          >
            A−
          </button>
          <button
            className="btn small"
            onClick={() => p.setZoom((z) => Math.min(ZOOM_MAX, z + zoomStep(z)))}
            disabled={p.zoom >= ZOOM_MAX}
            title="Bigger text"
            aria-label="Bigger text"
          >
            A+
          </button>
        </span>
        <select
          value={p.editorTheme}
          onChange={(e) => p.onEditorTheme(e.target.value as EditorThemeId)}
          aria-label="Editor theme"
          title="Code editor theme"
        >
          {EDITOR_THEMES.map((t) => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
        <button className="btn small" onClick={p.onCopy}>{p.codeCopied ? "Copied ✓" : "Copy code"}</button>
        <button className="btn small" onClick={p.onDownload} title={`Download ${p.activeTab.name}`}>Download</button>
        {p.tabCount > 1 && (
          <button className="btn small" onClick={p.onDownloadZip} title="Save all files as a .zip archive">
            Save .zip
          </button>
        )}
        <button className="btn small" onClick={p.onFork} title="Copy all files into your own new editable room">
          Make a copy
        </button>
        {!effectiveReadOnly && <button className="btn small" onClick={p.onHistory}>History</button>}
        {!effectiveReadOnly && <button className="btn small" onClick={p.onExplain} disabled={p.explainBusy}>Explain</button>}
        <button
          className={`btn small${p.hand ? " on" : ""}`}
          onClick={p.onToggleHand}
          aria-pressed={p.hand}
          title={p.hand ? "Lower hand" : "Raise hand"}
          aria-label={p.hand ? "Lower hand" : "Raise hand"}
        >
          ✋{p.hand ? " Lower" : ""}
        </button>
        {!effectiveReadOnly && anyHands && (
          <button className="btn small" onClick={p.onClearHands} title="Lower everyone's raised hand">
            Clear hands
          </button>
        )}
        {!p.readOnly && (
          <button
            className={`btn small${p.presenting ? " on" : ""}`}
            aria-pressed={p.presenting}
            onClick={p.onTogglePresenting}
            title={p.presenting ? "Stop inviting everyone to follow you" : "Invite everyone in the room to follow your screen"}
          >
            {p.presenting ? "Presenting" : "Follow me"}
          </button>
        )}
      </div>
      <span className={`status ${p.status}`}>{p.status}</span>
      {p.readOnly && <span className="chip">View only</span>}
      {!p.readOnly && p.locked && <span className="chip locked">Locked</span>}
      {(p.readOnly || p.locked) && (
        <button className="chip live-cta" onClick={p.onFork} title="Fork all files into your own editable room">
          Make my own copy →
        </button>
      )}
      {presenter && (
        <button className="chip live-cta" onClick={() => p.onFollow(presenter.id)} title={`Follow ${presenter.name}'s screen`}>
          Follow {presenter.name} →
        </button>
      )}
      {followed && (
        <button className="chip" onClick={() => p.onFollow(null)} title="Stop following">
          Following {followed.name} ✕
        </button>
      )}
      {p.notice && (
        <button className="notice" onClick={p.onDismissNotice} title="Dismiss">
          {p.notice} ✕
        </button>
      )}
      <ul className="people">
        <li>
          <button className="person" onClick={p.onRename} title="Rename yourself">
            <span className="dot" style={{ background: p.me.color }} />
            {p.hand && "✋ "}
            {p.me.name} (you)
          </button>
        </li>
        {p.others.map((u) => (
          <li key={u.id} className="person">
            <button
              className={`person-btn${p.following === u.id ? " on" : ""}`}
              onClick={() => p.onFollow(p.following === u.id ? null : u.id)}
              title={p.following === u.id ? `Stop following ${u.name}` : `Follow ${u.name}'s screen`}
            >
              <span className="dot" style={{ background: u.color }} />
              {u.hand && "✋ "}
              {u.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
