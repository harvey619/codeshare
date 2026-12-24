import { useDeferredValue, useMemo, useState } from "react";
import { diffRows, type Row as DiffRow, type Part } from "./diff";
import { CopyButton } from "./shared";

const parts = (ps: Part[]) => ps.map((p, i) => (p.changed ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>));

type SplitPair = { left: DiffRow | null; right: DiffRow | null };

function toSplit(rows: DiffRow[]): SplitPair[] {
  const out: SplitPair[] = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i].kind === "same") {
      out.push({ left: rows[i], right: rows[i] });
      i++;
      continue;
    }
    const dels: DiffRow[] = [];
    const adds: DiffRow[] = [];
    while (i < rows.length && rows[i].kind === "del") dels.push(rows[i++]);
    while (i < rows.length && rows[i].kind === "add") adds.push(rows[i++]);
    const n = Math.max(dels.length, adds.length);
    for (let k = 0; k < n; k++) out.push({ left: dels[k] ?? null, right: adds[k] ?? null });
  }
  return out;
}

function collapseRows(rows: DiffRow[], context = 3): (DiffRow | { kind: "gap"; count: number })[] {
  const keep = new Array<boolean>(rows.length).fill(false);
  rows.forEach((r, i) => {
    if (r.kind !== "same") {
      for (let j = Math.max(0, i - context); j <= Math.min(rows.length - 1, i + context); j++) keep[j] = true;
    }
  });
  const out: (DiffRow | { kind: "gap"; count: number })[] = [];
  let hidden = 0;
  rows.forEach((r, i) => {
    if (keep[i]) {
      if (hidden > 0) {
        out.push({ kind: "gap", count: hidden });
        hidden = 0;
      }
      out.push(r);
    } else {
      hidden++;
    }
  });
  if (hidden > 0) out.push({ kind: "gap", count: hidden });
  return out;
}

function toUnifiedPatch(rows: DiffRow[]) {
  return [
    "--- original",
    "+++ changed",
    ...rows.map((r) => (r.kind === "same" ? ` ${r.text}` : `${r.kind === "add" ? "+" : "-"}${r.parts.map((p) => p.text).join("")}`)),
  ].join("\n");
}

export default function DiffTool() {
  const [a, setA] = useState("function greet(name) {\n  console.log('Hello ' + name)\n}\n");
  const [b, setB] = useState("function greet(name) {\n  console.log(`Hello, ${name}!`);\n}\n\ngreet('class');\n");
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [split, setSplit] = useState(false);
  const [hideSame, setHideSame] = useState(false);
  const [dragSide, setDragSide] = useState<"a" | "b" | null>(null);

  const da = useDeferredValue(a);
  const db = useDeferredValue(b);
  const { rows, added, removed } = useMemo(
    () => diffRows(da, db, { ignoreWhitespace, ignoreCase }),
    [da, db, ignoreWhitespace, ignoreCase],
  );

  const visible = useMemo(() => (hideSame && (added || removed) ? collapseRows(rows) : rows), [rows, hideSame, added, removed]);
  const splitPairs = useMemo(() => (split ? toSplit(rows) : []), [rows, split]);
  const patch = useMemo(() => toUnifiedPatch(rows), [rows]);

  async function dropFile(side: "a" | "b", file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    if (side === "a") setA(text);
    else setB(text);
  }

  return (
    <div className="diff">
      <div className="diff-inputs">
        <label>
          Original (paste or drop a file)
          <textarea
            className={`code-area${dragSide === "a" ? " drop-over" : ""}`}
            value={a}
            onChange={(e) => setA(e.target.value)}
            onDragOver={(e) => { e.preventDefault(); setDragSide("a"); }}
            onDragLeave={() => setDragSide(null)}
            onDrop={(e) => { e.preventDefault(); setDragSide(null); dropFile("a", e.dataTransfer.files[0]); }}
            spellCheck={false}
          />
        </label>
        <label>
          Changed (paste or drop a file)
          <textarea
            className={`code-area${dragSide === "b" ? " drop-over" : ""}`}
            value={b}
            onChange={(e) => setB(e.target.value)}
            onDragOver={(e) => { e.preventDefault(); setDragSide("b"); }}
            onDragLeave={() => setDragSide(null)}
            onDrop={(e) => { e.preventDefault(); setDragSide(null); dropFile("b", e.dataTransfer.files[0]); }}
            spellCheck={false}
          />
        </label>
      </div>

      <div className="json-bar">
        <button className="btn" onClick={() => (setA(b), setB(a))}>⇄ Swap</button>
        <div className="seg" role="group" aria-label="Diff layout">
          <button className={!split ? "active" : ""} aria-pressed={!split} onClick={() => setSplit(false)}>Unified</button>
          <button className={split ? "active" : ""} aria-pressed={split} onClick={() => setSplit(true)}>Split</button>
        </div>
        <label>
          <input type="checkbox" checked={ignoreWhitespace} onChange={(e) => setIgnoreWhitespace(e.target.checked)} /> Ignore whitespace
        </label>
        <label>
          <input type="checkbox" checked={ignoreCase} onChange={(e) => setIgnoreCase(e.target.checked)} /> Ignore case
        </label>
        {!split && (
          <label>
            <input type="checkbox" checked={hideSame} onChange={(e) => setHideSame(e.target.checked)} /> Only differences
          </label>
        )}
        <CopyButton text={patch} label="Copy .diff" />
        <span className="diff-summary" role="status">
          {added || removed ? (
            <>
              <span className="plus">+{added}</span> <span className="minus">−{removed}</span>
            </>
          ) : (
            "No differences"
          )}
        </span>
      </div>

      {split ? (
        <div className="diff-out diff-split" role="table" aria-label="Differences">
          {splitPairs.map((pair, i) => (
            <div key={i} className="diff-split-row" role="row">
              <div className={`diff-cell ${pair.left?.kind ?? "empty"}`}>
                <span className="no">{pair.left && pair.left.kind !== "add" ? pair.left.oldNo : ""}</span>
                <code>{pair.left ? (pair.left.kind === "same" ? pair.left.text : parts(pair.left.parts)) : ""}</code>
              </div>
              <div className={`diff-cell ${pair.right?.kind ?? "empty"}`}>
                <span className="no">{pair.right && pair.right.kind !== "del" ? pair.right.newNo : ""}</span>
                <code>{pair.right ? (pair.right.kind === "same" ? pair.right.text : parts(pair.right.parts)) : ""}</code>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="diff-out" role="table" aria-label="Differences">
          {visible.map((r, i) =>
            r.kind === "gap" ? (
              <div key={i} className="diff-gap">… {r.count} unchanged {r.count === 1 ? "line" : "lines"} …</div>
            ) : (
              <div key={i} className={`diff-row ${r.kind}`} role="row">
                <span className="no">{r.kind !== "add" ? r.oldNo : ""}</span>
                <span className="no">{r.kind !== "del" ? r.newNo : ""}</span>
                <span className="sign">{r.kind === "add" ? "+" : r.kind === "del" ? "−" : " "}</span>
                <code>{r.kind === "same" ? r.text : parts(r.parts)}</code>
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}
