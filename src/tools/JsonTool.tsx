import { useRef, useState } from "react";
import { checkJson, formatJson } from "./json";
import { downloadBlob } from "./util";

const SAMPLE = '{"name":"harveys","tools":["qr","bg","json"],"limits":{"rooms":50,"ttlDays":14}}';
type Indent = "2" | "4" | "tab";

function describe(value: unknown) {
  if (Array.isArray(value)) return `array, ${value.length} items`;
  if (value && typeof value === "object") return `object, ${Object.keys(value).length} keys`;
  return typeof value === "string" ? "string" : value === null ? "null" : typeof value;
}

function isRecordArray(v: unknown): v is Record<string, unknown>[] {
  return Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === "object" && !Array.isArray(x));
}

function toCsv(rows: Record<string, unknown>[]): string {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [keys.map(esc).join(","), ...rows.map((r) => keys.map((k) => esc(r[k])).join(","))].join("\n");
}

function formatPath(path: (string | number)[]) {
  return path.reduce<string>(
    (acc, seg) => (typeof seg === "number" ? `${acc}[${seg}]` : /^[A-Za-z_$][\w$]*$/.test(seg) ? `${acc}.${seg}` : `${acc}[${JSON.stringify(seg)}]`),
    "$",
  );
}

function TreeNode({ name, value, path, onPickPath }: { name?: string | number; value: unknown; path: (string | number)[]; onPickPath: (p: string) => void }) {
  const fullPath = formatPath(path);
  const label = name !== undefined ? <button className="tree-key" onClick={() => onPickPath(fullPath)} title={`Copy path ${fullPath}`}>{String(name)}</button> : null;

  if (value === null || typeof value !== "object") {
    return (
      <div className="tree-leaf">
        {label}
        {label && ": "}
        <code className={`tree-val ${value === null ? "null" : typeof value}`}>{JSON.stringify(value)}</code>
      </div>
    );
  }
  const isArr = Array.isArray(value);
  const entries = isArr ? value.map((v, i) => [i, v] as const) : Object.entries(value);
  return (
    <details className="tree-branch" open={path.length < 2}>
      <summary>
        {label}
        {label && ": "}
        <span className="side-note">{isArr ? `[${entries.length}]` : `{${entries.length}}`}</span>
      </summary>
      <div className="tree-children">
        {entries.map(([k, v]) => (
          <TreeNode key={String(k)} name={k} value={v} path={[...path, k]} onPickPath={onPickPath} />
        ))}
      </div>
    </details>
  );
}

export default function JsonTool() {
  const [text, setText] = useState(SAMPLE);
  const [indent, setIndent] = useState<Indent>("2");
  const [sortKeys, setSortKeys] = useState(false);
  const [view, setView] = useState<"text" | "tree">("text");
  const [copied, setCopied] = useState(false);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const result = text.trim() ? checkJson(text) : null;

  function rewrite(minify: boolean) {
    if (!result?.ok) return;
    setText(formatJson(result.value, minify ? 0 : indent === "tab" ? "\t" : Number(indent), sortKeys));
  }

  function goToError() {
    if (!result || result.ok || result.line === null || !area.current) return;
    setView("text");
    const lines = text.split("\n");
    const offset = lines.slice(0, result.line - 1).reduce((n, l) => n + l.length + 1, 0) + (result.column ?? 1) - 1;
    setTimeout(() => {
      area.current?.focus();
      area.current?.setSelectionRange(offset, offset + 1);
    }, 0);
  }

  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function copyPath(p: string) {
    await navigator.clipboard.writeText(p);
    setCopiedPath(p);
    setTimeout(() => setCopiedPath(null), 1500);
  }

  async function loadFile(file: File | undefined) {
    if (!file) return;
    setText(await file.text());
  }

  const canCsv = result?.ok && isRecordArray(result.value);

  return (
    <div className="json">
      <div className="json-bar">
        <button className="btn primary" onClick={() => rewrite(false)} disabled={!result?.ok}>Format</button>
        <button className="btn" onClick={() => rewrite(true)} disabled={!result?.ok}>Minify</button>
        <div className="seg" role="group" aria-label="View">
          <button className={view === "text" ? "active" : ""} aria-pressed={view === "text"} onClick={() => setView("text")}>Text</button>
          <button className={view === "tree" ? "active" : ""} aria-pressed={view === "tree"} disabled={!result?.ok} onClick={() => setView("tree")}>Tree</button>
        </div>
        <label>
          Indent{" "}
          <select value={indent} onChange={(e) => setIndent(e.target.value as Indent)}>
            <option value="2">2 spaces</option>
            <option value="4">4 spaces</option>
            <option value="tab">Tab</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={sortKeys} onChange={(e) => setSortKeys(e.target.checked)} /> Sort keys
        </label>
        <button className="btn" onClick={copy} disabled={!text}>{copied ? "Copied ✓" : "Copy"}</button>
        <button className="btn" onClick={() => fileInput.current?.click()}>Open .json</button>
        <input ref={fileInput} type="file" accept=".json,application/json,text/plain" hidden onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ""; }} />
        <button className="btn" disabled={!result?.ok} onClick={() => downloadBlob(new Blob([text], { type: "application/json" }), "data.json")}>Save .json</button>
        {canCsv && (
          <button className="btn" onClick={() => downloadBlob(new Blob([toCsv(result.value as Record<string, unknown>[])], { type: "text/csv" }), "data.csv")}>
            Export CSV
          </button>
        )}
      </div>

      {result && (
        <p className={`json-status ${result.ok ? "ok" : "bad"}`} role="status">
          {result.ok ? (
            <>
              ✓ Valid JSON ({describe(result.value)})
              {copiedPath && <span className="side-note"> · Copied path <code>{copiedPath}</code></span>}
            </>
          ) : (
            <>
              ✗ {result.line !== null && `Line ${result.line}, column ${result.column}: `}
              {result.message}
              {result.line !== null && (
                <button className="link" onClick={goToError}>Show me</button>
              )}
            </>
          )}
        </p>
      )}

      {view === "tree" && result?.ok ? (
        <div className="json-tree" aria-label="JSON tree">
          <p className="side-note">Click any key to copy its JSONPath.</p>
          <TreeNode value={result.value} path={[]} onPickPath={copyPath} />
        </div>
      ) : (
        <textarea
          ref={area}
          className={`code-area${dragging ? " drop-over" : ""}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); loadFile(e.dataTransfer.files[0]); }}
          spellCheck={false}
          aria-label="JSON"
          placeholder="Paste or drop a .json file here"
        />
      )}
    </div>
  );
}
