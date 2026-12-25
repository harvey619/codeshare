import { Suspense, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { CATEGORIES, TOOLS, type Category, type Tool } from "./registry";
import { usePwa } from "../pwa";
import ToolBoundary from "./ToolBoundary";

const FAVS = "tools.favs";
const RECENT = "tools.recent";

const STUDIO_SHORTCUTS = [
  { href: "/tools/web", icon: "⚡", label: "Web Studio", tag: "HTML · CSS · JS" },
  { href: "/tools/python", icon: "🐍", label: "Python + Pygame", tag: "Cloud Sync" },
  { href: "/tools/cpp", icon: "⚙️", label: "C++ Studio", tag: "Instant Run" },
  { href: "/tools/whiteboard", icon: "✏️", label: "Whiteboard", tag: "Canvas" },
  { href: "/", icon: "⌘", label: "Live Code Room", tag: "Multiplayer" },
];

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
        <ToolBoundary>
          <Suspense fallback={<p className="tools-loading">Loading…</p>}>
            <tool.Component />
          </Suspense>
        </ToolBoundary>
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
  const { canInstall, isOffline, offlineReady, isStandalone, install } = usePwa();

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
        <div className="hero-eyebrow">
          <span className={`hero-dot${isOffline ? " off" : ""}`} aria-hidden="true" />
          <span>{TOOLS.length} local-first tools</span>
          <span className="hero-sep" aria-hidden="true">·</span>
          <span>{isOffline ? "Offline mode" : offlineReady ? "Offline ready" : "Zero sign-up"}</span>
          {canInstall && (
            <button className="hero-install" onClick={() => void install()}>
              ↓ Install app
            </button>
          )}
        </div>

        <h1>
          Small tools that <span className="hero-accent">just work.</span>
        </h1>
        <p>Fast studios and utilities for code, media, and class. Everything runs locally in your browser. Small tools work offline straight away, and most others once you've opened them online.</p>

        <div className="search-wrap">
          <svg className="search-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.75" />
            <path d="m13.5 13.5 4 4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
          <input
            ref={searchRef}
            className="tools-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools: python, web, pdf, diff…"
            aria-label="Search tools"
            onKeyDown={(e) => {
              if (e.key === "Enter" && shown.length > 0) location.href = `/tools/${shown[0].slug}`;
            }}
          />
          <kbd className="search-kbd" aria-hidden="true">/</kbd>
        </div>

        <nav className="studio-dock" aria-label="Quick launch studios">
          {STUDIO_SHORTCUTS.map((s) => (
            <a key={s.href} className="studio-pill" href={s.href}>
              <span className="studio-pill-icon" aria-hidden="true">{s.icon}</span>
              <span className="studio-pill-label">{s.label}</span>
              <span className="studio-pill-tag">{s.tag}</span>
            </a>
          ))}
        </nav>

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
        <section className="tool-section">
          <div className="section-head">
            <span className="section-dot fav-dot" aria-hidden="true" />
            <h2>Your favourites</h2>
            <span className="section-count">{bySlug(favs).length}</span>
            <span className="section-rule" aria-hidden="true" />
          </div>
          <ul className="tool-list">{bySlug(favs).map(card)}</ul>
        </section>
      )}
      {!filtering && recent.length > 0 && (
        <section className="tool-section">
          <div className="section-head">
            <span className="section-dot recent-dot" aria-hidden="true" />
            <h2>Recently used</h2>
            <span className="section-count">{bySlug(recent).length}</span>
            <span className="section-rule" aria-hidden="true" />
          </div>
          <ul className="tool-list">{bySlug(recent).map(card)}</ul>
        </section>
      )}

      {filtering ? (
        <section className="tool-section">
          <div className="section-head">
            <span className="section-dot" aria-hidden="true" />
            <h2>{shown.length} {shown.length === 1 ? "tool" : "tools"}</h2>
            <span className="section-rule" aria-hidden="true" />
          </div>
          {shown.length === 0 && <p className="side-note">Nothing matches. Try a different word.</p>}
          <ul className="tool-list">{shown.map(card)}</ul>
        </section>
      ) : (
        CATEGORIES.map((c) => {
          const items = TOOLS.filter((t) => t.category === c);
          return (
            <section key={c} className="tool-section" data-cat={c}>
              <div className="section-head">
                <span className="section-dot" aria-hidden="true" />
                <h2>{c}</h2>
                <span className="section-count">{items.length}</span>
                <span className="section-rule" aria-hidden="true" />
              </div>
              <ul className="tool-list">{items.map(card)}</ul>
            </section>
          );
        })
      )}

      <footer className="tools-footer">
        <span>Private by default · Files stay on your device</span>
        <span className="tools-footer-right">
          {isStandalone ? (
            <span className="pwa-badge">Installed app ✓</span>
          ) : canInstall ? (
            <button className="btn small" onClick={() => void install()}>↓ Install for offline use</button>
          ) : offlineReady ? (
            <span className="pwa-badge">Offline ready · PWA</span>
          ) : null}
        </span>
      </footer>
    </main>
  );
}

function Card({ tool, fav, onFav }: { tool: Tool; fav: boolean; onFav: () => void }) {
  function onMove(e: MouseEvent<HTMLLIElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
  }

  return (
    <li className={`tool-card${tool.wide ? " is-studio" : ""}`} data-cat={tool.category} onMouseMove={onMove}>
      <a href={`/tools/${tool.slug}`}>
        <div className="tool-card-top">
          <span className="tool-icon" aria-hidden="true">{tool.icon}</span>
          {tool.wide && <span className="studio-tag">Studio</span>}
        </div>
        <strong>{tool.name}</strong>
        <span className="tool-blurb">{tool.blurb}</span>
        <span className="tool-go" aria-hidden="true">Open ↗</span>
      </a>
      <button
        className={`fav${fav ? " on" : ""}`}
        onClick={onFav}
        aria-pressed={fav}
        aria-label={`${fav ? "Remove" : "Add"} ${tool.name} ${fav ? "from" : "to"} favourites`}
        title={fav ? "Remove from favourites" : "Add to favourites"}
      >
        {fav ? "★" : "☆"}
      </button>
    </li>
  );
}
