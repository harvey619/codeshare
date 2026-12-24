import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { CATEGORIES, TOOLS, type Category, type Tool } from "./registry";

const FAVS = "tools.favs";
const RECENT = "tools.recent";

function loadList(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v.filter((s) => typeof s === "string") : [];
  } catch {
    return [];
  }
}
function saveList(key: string, list: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // private mode: not remembered
  }
}

export default function ToolsPage() {
  const slug = location.pathname.split("/")[2] ?? "";
  const tool = TOOLS.find((t) => t.slug === slug);
  const [jumpOpen, setJumpOpen] = useState(false);

  useEffect(() => {
    document.title = tool ? `${tool.name} · harveys` : "Tools · harveys";
    if (tool) saveList(RECENT, [tool.slug, ...loadList(RECENT).filter((s) => s !== tool.slug)].slice(0, 4));
  }, [tool]);

  // Cmd/Ctrl+K anywhere inside /tools opens quick-jump (or focuses search on the index).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (tool) setJumpOpen((v) => !v);
        else document.querySelector<HTMLInputElement>(".tools-search")?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [tool]);

  if (tool) {
    return (
      <main className={`tools${tool.wide ? " wide" : ""}`}>
        <div className="tool-top">
          <a className="back" href="/tools">← All tools</a>
          <h1><span aria-hidden="true">{tool.icon}</span> {tool.name}</h1>
          <button className="btn small tool-jump-btn" onClick={() => setJumpOpen(true)} title="Jump to another tool (Ctrl/Cmd + K)">
            Jump… <kbd>⌘K</kbd>
          </button>
        </div>
        <Suspense fallback={<p className="tools-loading">Loading…</p>}>
          <tool.Component />
        </Suspense>
        {jumpOpen && <QuickJump current={tool.slug} onClose={() => setJumpOpen(false)} />}
      </main>
    );
  }
  return <Index unknown={slug} />;
}

function QuickJump({ current, onClose }: { current: string; onClose: () => void }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return TOOLS.filter((t) => {
      const hay = `${t.name} ${t.blurb} ${t.keywords} ${t.category}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog jump-dialog" role="dialog" aria-label="Jump to tool" onClick={(e) => e.stopPropagation()}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Jump to a tool… (Enter to open)"
          aria-label="Filter tools"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Enter" && shown.length > 0) location.href = `/tools/${shown[0].slug}`;
          }}
        />
        <ul className="jump-list">
          {shown.map((t) => (
            <li key={t.slug}>
              <a className={`jump-item${t.slug === current ? " active" : ""}`} href={`/tools/${t.slug}`}>
                <span aria-hidden="true">{t.icon}</span>
                <strong>{t.name}</strong>
                <span className="side-note">{t.category}</span>
              </a>
            </li>
          ))}
          {shown.length === 0 && <li className="side-note">No matching tools.</li>}
        </ul>
      </div>
    </div>
  );
}

function Index({ unknown }: { unknown: string }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "All">("All");
  const [favs, setFavs] = useState(() => loadList(FAVS));
  const [recent] = useState(() => loadList(RECENT));
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (window.matchMedia?.("(pointer: fine)").matches) searchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return TOOLS.filter((t) => {
      if (category !== "All" && t.category !== category) return false;
      const hay = `${t.name} ${t.blurb} ${t.keywords} ${t.category}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [query, category]);

  function toggleFav(slug: string) {
    const next = favs.includes(slug) ? favs.filter((s) => s !== slug) : [...favs, slug];
    setFavs(next);
    saveList(FAVS, next);
  }

  const bySlug = (list: string[]) => list.map((s) => TOOLS.find((t) => t.slug === s)).filter((t): t is Tool => !!t);
  const filtering = query !== "" || category !== "All";
  const card = (t: Tool) => <Card key={t.slug} tool={t} fav={favs.includes(t.slug)} onFav={() => toggleFav(t.slug)} />;

  return (
    <main className="tools index">
      <section className="tools-hero">
        <h1>Small tools that just work.</h1>
        <p>{TOOLS.length} free tools for class and code. No sign-up, and your files stay on your device.</p>
        <input
          ref={searchRef}
          className="tools-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tools: pdf, python, diff…"
          aria-label="Search tools"
          onKeyDown={(e) => {
            if (e.key === "Enter" && shown.length > 0) location.href = `/tools/${shown[0].slug}`;
          }}
        />
        <div className="tools-cats" role="group" aria-label="Category">
          {(["All", ...CATEGORIES] as const).map((c) => (
            <button key={c} className={`cat${category === c ? " active" : ""}`} aria-pressed={category === c} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
        </div>
      </section>

      {unknown && <p className="side-note error">No tool called “{unknown}”.</p>}

      {!filtering && favs.length > 0 && (
        <section>
          <h2>Your favourites</h2>
          <ul className="tool-list">{bySlug(favs).map(card)}</ul>
        </section>
      )}
      {!filtering && recent.length > 0 && (
        <section>
          <h2>Recently used</h2>
          <ul className="tool-list">{bySlug(recent).map(card)}</ul>
        </section>
      )}

      {filtering ? (
        <section>
          <h2>{shown.length} {shown.length === 1 ? "tool" : "tools"}</h2>
          {shown.length === 0 && <p className="side-note">Nothing matches. Try a different word.</p>}
          <ul className="tool-list">{shown.map(card)}</ul>
        </section>
      ) : (
        CATEGORIES.map((c) => (
          <section key={c}>
            <h2>{c}</h2>
            <ul className="tool-list">{TOOLS.filter((t) => t.category === c).map(card)}</ul>
          </section>
        ))
      )}
    </main>
  );
}

function Card({ tool, fav, onFav }: { tool: Tool; fav: boolean; onFav: () => void }) {
  return (
    <li className="tool-card">
      <a href={`/tools/${tool.slug}`}>
        <span className="tool-icon" aria-hidden="true">{tool.icon}</span>
        <strong>{tool.name}</strong>
        <span className="tool-blurb">{tool.blurb}</span>
      </a>
      <button className={`fav${fav ? " on" : ""}`} onClick={onFav} aria-pressed={fav} aria-label={`${fav ? "Remove" : "Add"} ${tool.name} ${fav ? "from" : "to"} favourites`} title={fav ? "Remove from favourites" : "Add to favourites"}>
        {fav ? "★" : "☆"}
      </button>
    </li>
  );
}
