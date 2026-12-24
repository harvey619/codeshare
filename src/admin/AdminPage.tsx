import { useCallback, useEffect, useState } from "react";
import LinksPanel from "./LinksPanel";
import { base64ToBytes } from "../tools/pyProject";
import { sendProjectToPython } from "../tools/handoff";

// The teacher's dashboard: every room the directory knows about, with End and Delete.
// The admin token is kept in this browser only.

type Room = {
  name: string;
  size: number;
  people: number;
  images: number;
  files: number;
  lastEdit: number | null;
  expires: number | null;
  updated: number;
  pinned?: boolean;
  locked?: boolean;
};
type Workspace = { name: string; files: number; assets: number; size: number; updated: number };
type InspectedWorkspace = {
  username: string;
  files: { name: string; content: string }[];
  assets: { name: string; mime: string; b64: string }[];
  updatedAt: number | null;
};
type Data = { rooms: Room[]; workspaces?: Workspace[]; totals: { rooms: number; active: number; people: number; bytes: number; workspaces?: number } };

const KEY = "codeshare-admin-token";
const FREE_STORAGE = 5 * 1024 ** 3; // Workers Free: 5 GB of Durable Object storage in total

const size = (b: number) => (b < 1024 ** 2 ? `${Math.max(1, Math.round(b / 1024))} KB` : b < 1024 ** 3 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${(b / 1024 ** 3).toFixed(2)} GB`);
function ago(t: number | null) {
  if (!t) return "–";
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}
const until = (t: number | null) => (t ? `in ${Math.max(0, Math.round((t - Date.now()) / 86400000))} days` : "–");

function loadToken() {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export default function AdminPage() {
  const [token, setToken] = useState(loadToken);
  const [draft, setDraft] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tick, setTick] = useState(0); // Refresh also reloads the short links
  const [inspect, setInspect] = useState<InspectedWorkspace | null>(null);
  const [inspectFile, setInspectFile] = useState(0);

  const api = useCallback(
    async (path: string, method = "GET", body?: unknown) => {
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const res = await fetch(`/api/admin/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const result = await res.json().catch(() => ({}));
      if (res.status === 401) {
        try {
          localStorage.removeItem(KEY);
        } catch {
          // ignore
        }
        setToken("");
      }
      if (!res.ok) throw new Error(result.error ?? `Request failed (${res.status})`);
      return result;
    },
    [token],
  );

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      setData(await api("rooms"));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load rooms");
    }
  }, [api, token]);

  useEffect(() => {
    document.title = "Admin · harveys";
    if (!token) return;
    const first = setTimeout(refresh, 0);
    const id = setInterval(refresh, 10_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [token, refresh]);

  async function toggleFlag(room: Room, kind: "lock" | "pin") {
    const next = kind === "lock" ? !room.locked : !room.pinned;
    setBusy(`${room.name}:${kind}`);
    try {
      await api(`rooms/${encodeURIComponent(room.name)}/${kind}`, "POST", kind === "lock" ? { locked: next } : { pinned: next });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work");
    }
    setBusy(null);
  }

  async function act(room: Room, action: "end" | "delete") {
    const ask =
      action === "end"
        ? `End the session in /${room.name}? Everyone is disconnected; the content stays.`
        : `Delete /${room.name} for good? Its code, files, images and history are erased. This can't be undone.`;
    if (!confirm(ask)) return;
    setBusy(`${room.name}:${action}`);
    try {
      await api(`rooms/${encodeURIComponent(room.name)}/${action}`, "POST");
      setTimeout(refresh, 1500); // the room reports its new state about a second later
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work");
    }
    setBusy(null);
  }

  async function viewWorkspace(ws: Workspace) {
    setBusy(`ws:view:${ws.name}`);
    try {
      const res: InspectedWorkspace = await api(`workspaces/${encodeURIComponent(ws.name)}`);
      setInspect(res);
      setInspectFile(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load student project");
    }
    setBusy(null);
  }

  async function openInPlayground(ws: InspectedWorkspace) {
    await sendProjectToPython(
      {
        label: ws.username,
        files: ws.files,
        assets: ws.assets.map((a) => ({ name: a.name, mime: a.mime, bytes: base64ToBytes(a.b64).slice().buffer })),
      },
      true,
    );
  }

  async function resetPin(ws: Workspace) {
    if (!confirm(`Reset PIN for student "${ws.name}"? Their files stay; they can pick a new PIN next time they sign in.`)) return;
    setBusy(`ws:${ws.name}`);
    try {
      await api(`workspaces/${encodeURIComponent(ws.name)}/reset-pin`, "POST");
      setNotice(`PIN reset for ${ws.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work");
    }
    setBusy(null);
  }

  async function deleteWorkspace(ws: Workspace) {
    if (!confirm(`Delete student playground "${ws.name}" and all its files? This can't be undone.`)) return;
    setBusy(`ws:${ws.name}`);
    try {
      await api(`workspaces/${encodeURIComponent(ws.name)}`, "DELETE");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work");
    }
    setBusy(null);
  }

  async function clearEmpty() {
    if (!confirm("Delete every room with nobody in it, no files or images, and no text? This can't be undone.")) return;
    setBusy("clear-empty");
    try {
      const r: { deleted: number } = await api("clear-empty", "POST");
      setNotice(r.deleted === 0 ? "No empty rooms to clear." : `Cleared ${r.deleted} empty room${r.deleted === 1 ? "" : "s"}.`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work");
    }
    setBusy(null);
  }

  if (!token) {
    return (
      <main className="tools admin">
        <h1>Admin</h1>
        <form
          className="card admin-login"
          onSubmit={(e) => {
            e.preventDefault();
            const t = draft.trim();
            if (!t) return;
            try {
              localStorage.setItem(KEY, t);
            } catch {
              // kept for this visit only
            }
            setToken(t);
          }}
        >
          <label className="field">
            Admin token
            <input className="code-input" type="password" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus autoComplete="current-password" />
          </label>
          {error && <p className="side-note error">{error}</p>}
          <button className="btn primary">Open dashboard</button>
          <p className="side-note">This is the ADMIN_TOKEN secret. It's remembered in this browser until you sign out.</p>
        </form>
        {inspect && (
        <div className="backdrop" onClick={() => setInspect(null)}>
          <div className="dialog history" role="dialog" aria-label={`Student project ${inspect.username}`} onClick={(e) => e.stopPropagation()}>
            <div className="field-head">
              <label>Student: {inspect.username}</label>
              <span className="hint">{inspect.files.length} files · {inspect.assets.length} assets</span>
            </div>
            <div className="tabs py-tabs" role="tablist">
              {inspect.files.map((f, i) => (
                <div key={f.name} className={`tab${i === inspectFile ? " active" : ""}`}>
                  <button role="tab" aria-selected={i === inspectFile} className="tab-name" onClick={() => setInspectFile(i)}>
                    {f.name}
                  </button>
                </div>
              ))}
            </div>
            <pre className="result inspect-code">{inspect.files[inspectFile]?.content || "(empty)"}</pre>
            {inspect.assets.length > 0 && (
              <div className="py-asset-list">
                {inspect.assets.map((a) => (
                  <span key={a.name} className="py-asset-chip">
                    {a.mime.startsWith("image/") && <img src={`data:${a.mime};base64,${a.b64}`} alt={a.name} />}
                    <span>{a.name}</span>
                  </span>
                ))}
              </div>
            )}
            <div className="dialog-actions">
              <button className="btn" onClick={() => setInspect(null)}>Close</button>
              <button className="btn primary" onClick={() => openInPlayground(inspect)}>Open &amp; Run in Playground →</button>
            </div>
          </div>
        </div>
      )}
    </main>
    );
  }

  const rooms = (data?.rooms ?? []).filter((r) => r.name.includes(filter.toLowerCase().trim()));
  const t = data?.totals;
  const used = t ? t.bytes / FREE_STORAGE : 0;

  return (
    <main className="tools admin">
      <div className="tool-top">
        <h1>Admin</h1>
        <button
          className="btn small"
          onClick={() => {
            refresh();
            setTick((n) => n + 1);
          }}
        >
          Refresh
        </button>
        <button className="btn small danger" onClick={clearEmpty} disabled={!!busy}>
          {busy === "clear-empty" ? "Clearing…" : "Clear empty rooms"}
        </button>
        <button
          className="btn small"
          onClick={() => {
            try {
              localStorage.removeItem(KEY);
            } catch {
              // ignore
            }
            setToken("");
            setData(null);
          }}
        >
          Sign out
        </button>
      </div>
      {error && <p className="json-status bad" role="status">✗ {error}</p>}
      {notice && <p className="json-status ok" role="status">✓ {notice}</p>}

      {t && (
        <div className="stats">
          <div className="stat"><strong>{t.active}</strong><span>active rooms</span></div>
          <div className="stat"><strong>{t.people}</strong><span>people online</span></div>
          <div className="stat"><strong>{t.rooms}</strong><span>rooms stored</span></div>
          <div className="stat">
            <strong>{size(t.bytes)}</strong>
            <span>of 5 GB free storage ({(used * 100).toFixed(used < 0.01 ? 2 : 1)}%)</span>
            <div className="meter"><div style={{ width: `${Math.min(100, used * 100)}%` }} /></div>
          </div>
        </div>
      )}

      <LinksPanel api={api} tick={tick} onError={setError} />

      <h2 className="admin-h2">Rooms</h2>
      <input className="code-input admin-filter" type="search" placeholder="Filter rooms" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter rooms" />

      {data && rooms.length === 0 && <p className="side-note">No rooms yet. Rooms appear here once someone edits or joins them.</p>}
      {rooms.length > 0 && (
        <div className="table-wrap">
          <table className="grid-table admin-table">
            <thead>
              <tr>
                <th>Room</th><th>Online</th><th>Size</th><th>Files</th><th>Last edit</th><th>Expires</th><th />
              </tr>
            </thead>
            <tbody>
              {rooms.map((r) => (
                <tr key={r.name} className={r.people > 0 ? "live" : ""}>
                  <td>
                    <a href={`/${r.name}`} target="_blank" rel="noreferrer">/{r.name}</a>
                    {r.pinned && <span className="room-tag" title="Pinned: does not expire">Pinned</span>}
                    {r.locked && <span className="room-tag locked" title="Locked: read-only for everyone">Locked</span>}
                  </td>
                  <td>{r.people > 0 ? <span className="online">● {r.people}</span> : <span className="side-note">0</span>}</td>
                  <td>{size(r.size)}</td>
                  <td>{r.files + r.images > 0 ? `${r.images} img, ${r.files} files` : "–"}</td>
                  <td>{ago(r.lastEdit)}</td>
                  <td>{r.pinned ? "Never" : until(r.expires)}</td>
                  <td>
                    <div className="admin-actions">
                      <button className="btn small" disabled={!!busy} onClick={() => toggleFlag(r, "pin")}>{r.pinned ? "Unpin" : "Pin"}</button>
                      <button className="btn small" disabled={!!busy} onClick={() => toggleFlag(r, "lock")}>{r.locked ? "Unlock" : "Lock"}</button>
                      <button className="btn small" disabled={r.people === 0 || !!busy} onClick={() => act(r, "end")}>End</button>
                      <button className="btn small danger" disabled={!!busy} onClick={() => act(r, "delete")}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="side-note">Updates every 10 seconds. Rooms made before the dashboard existed show up the next time they're used.</p>

      {(data?.workspaces?.length ?? 0) > 0 && (
        <>
          <h2 className="admin-h2">Python playgrounds ({data!.workspaces!.length})</h2>
          <div className="table-wrap">
            <table className="grid-table admin-table">
              <thead>
                <tr>
                  <th>Username</th><th>Files</th><th>Size</th><th>Last saved</th><th />
                </tr>
              </thead>
              <tbody>
                {data!.workspaces!.map((w) => (
                  <tr key={w.name}>
                    <td><code>{w.name}</code></td>
                    <td>{w.files} code{w.assets > 0 ? `, ${w.assets} assets` : ""}</td>
                    <td>{size(w.size)}</td>
                    <td>{ago(w.updated)}</td>
                    <td>
                      <div className="admin-actions">
                        <button className="btn small primary" disabled={!!busy} onClick={() => viewWorkspace(w)}>View code</button>
                        <button className="btn small" disabled={!!busy} onClick={() => resetPin(w)}>Reset PIN</button>
                        <button className="btn small danger" disabled={!!busy} onClick={() => deleteWorkspace(w)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {inspect && (
        <div className="backdrop" onClick={() => setInspect(null)}>
          <div className="dialog history" role="dialog" aria-label={`Student project ${inspect.username}`} onClick={(e) => e.stopPropagation()}>
            <div className="field-head">
              <label>Student: {inspect.username}</label>
              <span className="hint">{inspect.files.length} files · {inspect.assets.length} assets</span>
            </div>
            <div className="tabs py-tabs" role="tablist">
              {inspect.files.map((f, i) => (
                <div key={f.name} className={`tab${i === inspectFile ? " active" : ""}`}>
                  <button role="tab" aria-selected={i === inspectFile} className="tab-name" onClick={() => setInspectFile(i)}>
                    {f.name}
                  </button>
                </div>
              ))}
            </div>
            <pre className="result inspect-code">{inspect.files[inspectFile]?.content || "(empty)"}</pre>
            {inspect.assets.length > 0 && (
              <div className="py-asset-list">
                {inspect.assets.map((a) => (
                  <span key={a.name} className="py-asset-chip">
                    {a.mime.startsWith("image/") && <img src={`data:${a.mime};base64,${a.b64}`} alt={a.name} />}
                    <span>{a.name}</span>
                  </span>
                ))}
              </div>
            )}
            <div className="dialog-actions">
              <button className="btn" onClick={() => setInspect(null)}>Close</button>
              <button className="btn primary" onClick={() => openInPlayground(inspect)}>Open &amp; Run in Playground →</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
