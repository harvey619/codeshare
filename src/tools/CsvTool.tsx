import { useMemo, useRef, useState } from "react";
import { parseDelimited, rowsToJson, rowsToMarkdown } from "./extraLib";
import { CopyButton } from "./shared";
import { downloadBlob } from "./util";

const SAMPLE = `name,language,score,passed
Ana,Python,94,yes
Ben,JavaScript,81,yes
Cy,Python,76,yes
Dev,HTML,62,no
Eva,JavaScript,98,yes`;

export default function CsvTool() {
  const [text, setText] = useState(SAMPLE);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<{ col: number; asc: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => parseDelimited(text), [text]);
  const headers = useMemo(() => parsed[0] ?? [], [parsed]);
  const body = useMemo(() => parsed.slice(1), [parsed]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    let list = q ? body.filter((r) => r.some((cell) => cell.toLowerCase().includes(q))) : [...body];
    if (sort) {
      const { col, asc } = sort;
      list.sort((a, b) => {
        const av = a[col] ?? "";
        const bv = b[col] ?? "";
        const an = Number(av), bn = Number(bv);
        const cmp = av !== "" && bv !== "" && !Number.isNaN(an) && !Number.isNaN(bn) ? an - bn : av.localeCompare(bv);
        return asc ? cmp : -cmp;
      });
    }
    return list;
  }, [body, filter, sort]);

  const jsonText = useMemo(() => (headers.length ? JSON.stringify(rowsToJson(headers, shown), null, 2) : ""), [headers, shown]);
  const mdText = useMemo(() => (headers.length ? rowsToMarkdown(headers, shown) : ""), [headers, shown]);

  function toggleSort(col: number) {
    setSort((prev) => (prev?.col === col ? (prev.asc ? { col, asc: false } : null) : { col, asc: true }));
  }

  async function loadFile(file: File | undefined) {
    if (!file) return;
    setText(await file.text());
    setSort(null);
    setFilter("");
  }

  return (
    <div className="stack">
      <div className="json-bar">
        <button className="btn" onClick={() => fileInput.current?.click()}>Open .csv / .tsv</button>
        <input ref={fileInput} type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values,text/plain" hidden onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ""; }} />
        <CopyButton text={jsonText} label="Copy JSON" className="btn small" />
        <CopyButton text={mdText} label="Copy Markdown" className="btn small" />
        <button className="btn small" disabled={!jsonText} onClick={() => downloadBlob(new Blob([jsonText], { type: "application/json" }), "table.json")}>
          Save JSON
        </button>
        <button className="btn small" disabled={!text.trim()} onClick={() => downloadBlob(new Blob([text], { type: "text/csv" }), "table.csv")}>
          Save CSV
        </button>
        <span className="side-note">{body.length} rows · {headers.length} columns</span>
      </div>

      <label className="field">
        CSV or TSV data (paste or drop a file)
        <textarea
          className={`code-area short${dragging ? " drop-over" : ""}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); loadFile(e.dataTransfer.files[0]); }}
          spellCheck={false}
          placeholder="Paste CSV/TSV or drop a file here"
        />
      </label>

      {headers.length > 0 && (
        <>
          <input
            className="code-input"
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter rows…"
            aria-label="Filter rows"
          />
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr>
                  {headers.map((h, i) => (
                    <th key={i}>
                      <button className="sort-head" onClick={() => toggleSort(i)}>
                        {h || `Col ${i + 1}`}
                        {sort?.col === i ? (sort.asc ? " ▲" : " ▼") : ""}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 250).map((r, ri) => (
                  <tr key={ri}>
                    {headers.map((_, ci) => (
                      <td key={ci}>{r[ci] ?? ""}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.length > 250 && <p className="side-note">Showing first 250 of {shown.length} matching rows. Export includes all rows.</p>}
        </>
      )}
    </div>
  );
}
