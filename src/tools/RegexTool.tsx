import { useMemo, useState, type ReactNode } from "react";
import { CopyButton } from "./shared";

const FLAGS: [string, string][] = [["g", "all matches"], ["i", "ignore case"], ["m", "multiline ^ $"], ["s", ". matches newline"]];
const MAX_MATCHES = 500;

const PRESETS: { name: string; pattern: string; flags: string; sample?: string }[] = [
  { name: "Email", pattern: "(?<user>[\\w.+-]+)@(?<host>[\\w-]+\\.[\\w.-]+)", flags: "gi" },
  { name: "URL", pattern: "https?://[\\w.-]+(?:/[\\w./?%&=-]*)?", flags: "gi" },
  { name: "Date (ISO)", pattern: "(?<year>\\d{4})-(?<month>\\d{2})-(?<day>\\d{2})", flags: "g" },
  { name: "Hex colour", pattern: "#(?:[0-9a-f]{6}|[0-9a-f]{3})\\b", flags: "gi" },
  { name: "IPv4", pattern: "\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b", flags: "g" },
  { name: "Identifier", pattern: "\\b[a-zA-Z_]\\w*\\b", flags: "g" },
];

export default function RegexTool() {
  const [pattern, setPattern] = useState("(\\w+)@(\\w+)\\.com");
  const [flags, setFlags] = useState("gi");
  const [text, setText] = useState("Write to ana@school.com or BEN@class.com.\nNot an email: hello@world");
  const [showReplace, setShowReplace] = useState(false);
  const [replacement, setReplacement] = useState("$1 [at] $2");

  const result = useMemo(() => {
    if (!pattern) return { matches: [] as RegExpExecArray[], error: null as string | null, replaced: text };
    try {
      const re = new RegExp(pattern, flags.includes("g") ? flags : flags + "g");
      const matches: RegExpExecArray[] = [];
      for (const m of text.matchAll(re)) {
        matches.push(m as RegExpExecArray);
        if (matches.length >= MAX_MATCHES || !flags.includes("g")) break;
      }
      const repRe = new RegExp(pattern, flags);
      const replaced = showReplace ? text.replace(repRe, replacement) : "";
      return { matches, error: null, replaced };
    } catch (err) {
      return { matches: [], error: err instanceof Error ? err.message : "Invalid pattern", replaced: "" };
    }
  }, [pattern, flags, text, showReplace, replacement]);

  const highlighted = useMemo(() => {
    const out: ReactNode[] = [];
    let at = 0;
    result.matches.forEach((m, i) => {
      if (m[0] === "") return;
      out.push(text.slice(at, m.index));
      out.push(<mark key={i}>{m[0]}</mark>);
      at = m.index + m[0].length;
    });
    out.push(text.slice(at));
    return out;
  }, [result.matches, text]);

  return (
    <div className="stack">
      <div className="regex-row">
        <span className="slash">/</span>
        <input className="code-input" value={pattern} onChange={(e) => setPattern(e.target.value)} spellCheck={false} aria-label="Pattern" placeholder="pattern" />
        <span className="slash">/{flags}</span>
      </div>
      <div className="json-bar">
        {FLAGS.map(([f, label]) => (
          <label key={f}>
            <input type="checkbox" checked={flags.includes(f)} onChange={(e) => setFlags(e.target.checked ? flags + f : flags.replace(f, ""))} /> <code>{f}</code> {label}
          </label>
        ))}
        <button className={`btn small${showReplace ? " on" : ""}`} aria-pressed={showReplace} onClick={() => setShowReplace((v) => !v)}>
          Replace
        </button>
      </div>
      <div className="json-bar">
        <span className="side-note">Presets:</span>
        {PRESETS.map((p) => (
          <button key={p.name} className="btn small" onClick={() => (setPattern(p.pattern), setFlags(p.flags))}>
            {p.name}
          </button>
        ))}
      </div>
      {result.error ? (
        <p className="json-status bad" role="status">✗ {result.error}</p>
      ) : (
        <p className="json-status ok" role="status">
          {result.matches.length} {result.matches.length === 1 ? "match" : "matches"}
          {result.matches.length >= MAX_MATCHES && " (showing the first 500)"}
        </p>
      )}
      {showReplace && (
        <label className="field">
          Replacement (use $1, $2 or $&lt;name&gt;)
          <input className="code-input" value={replacement} onChange={(e) => setReplacement(e.target.value)} spellCheck={false} aria-label="Replacement" />
        </label>
      )}
      <label className="field">
        Test text
        <textarea className="code-area" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      </label>
      <div className="regex-out" aria-label="Highlighted matches">{highlighted}</div>
      {showReplace && !result.error && (
        <div className="field">
          <div className="field-head">
            <label htmlFor="regex-replaced">Replaced output</label>
            <CopyButton text={result.replaced} />
          </div>
          <textarea id="regex-replaced" className="code-area short" value={result.replaced} readOnly spellCheck={false} />
        </div>
      )}
      {result.matches.length > 0 && (
        <table className="grid-table">
          <thead>
            <tr><th>#</th><th>Match</th><th>Groups</th><th>At</th></tr>
          </thead>
          <tbody>
            {result.matches.slice(0, 50).map((m, i) => {
              const named = m.groups ? Object.entries(m.groups) : [];
              return (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td><code>{m[0]}</code></td>
                  <td>
                    {named.length > 0
                      ? named.map(([k, v]) => <code key={k} className="group">{k}={v ?? "∅"}</code>)
                      : m.slice(1).map((g, j) => <code key={j} className="group">{g ?? "∅"}</code>)}
                  </td>
                  <td>{m.index}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
