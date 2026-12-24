import { getServerByName } from "partyserver";
import { LINK_LIMITS, checkTarget, normalizeSlug } from "../shared/links";
import { normalizeUsername } from "../shared/limits";
import { json, roomFromPath } from "./http";

async function sha256(text: string) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
}

/** Constant-time check of the admin token (hashing first makes the lengths equal). */
async function isAdmin(request: Request, env: Env) {
  const given = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!env.ADMIN_TOKEN || !given) return false;
  return crypto.subtle.timingSafeEqual(await sha256(given), await sha256(env.ADMIN_TOKEN));
}

function parseWorkspaceKey(segment: string): string | null {
  let raw = "";
  try { raw = decodeURIComponent(segment); } catch { return null; }
  if (raw.startsWith("web:") || raw.startsWith("cpp:")) {
    const prefix = raw.slice(0, 4);
    const u = normalizeUsername(raw.slice(4));
    return u ? `${prefix}${u}` : null;
  }
  return normalizeUsername(raw);
}

/** The admin page's API: list rooms with totals, end/delete rooms, and manage short links. */
export async function handleAdmin(request: Request, env: Env, path: string) {
  if (!env.ADMIN_TOKEN) return json({ error: "Admin isn't set up: add the ADMIN_TOKEN secret" }, 503);
  if (!(await isAdmin(request, env))) return json({ error: "Wrong admin token" }, 401);

  if (path === "/api/admin/rooms" && request.method === "GET") {
    const dir = env.Directory.getByName("main");
    const [rooms, workspaces] = await Promise.all([dir.list(), dir.listWorkspaces()]);
    const totals = {
      rooms: rooms.length,
      active: rooms.filter((r) => r.people > 0).length,
      people: rooms.reduce((n, r) => n + r.people, 0),
      bytes: rooms.reduce((n, r) => n + r.size, 0) + workspaces.reduce((n, w) => n + w.size, 0),
      workspaces: workspaces.length,
    };
    return json({ rooms, workspaces, totals }, 200);
  }

  const wsInspect = path.match(/^\/api\/admin\/workspaces\/([^/]+)$/);
  if (wsInspect && request.method === "GET") {
    const key = parseWorkspaceKey(wsInspect[1]);
    if (!key) return json({ error: "bad username" }, 400);
    const stub = env.Workspace.getByName(key);
    const url = new URL(request.url);
    url.pathname = "/internal/admin/inspect";
    return stub.fetch(new Request(url, { method: "GET", headers: { "x-codeshare-admin": env.ADMIN_TOKEN, "x-codeshare-user": key } }));
  }

  const wsReset = path.match(/^\/api\/admin\/workspaces\/([^/]+)\/reset-pin$/);
  if (wsReset && request.method === "POST") {
    const key = parseWorkspaceKey(wsReset[1]);
    if (!key) return json({ error: "bad username" }, 400);
    const stub = env.Workspace.getByName(key);
    const url = new URL(request.url);
    url.pathname = "/internal/admin/reset-pin";
    return stub.fetch(new Request(url, { method: "POST", headers: { "x-codeshare-admin": env.ADMIN_TOKEN, "x-codeshare-user": key } }));
  }

  const wsDelete = path.match(/^\/api\/admin\/workspaces\/([^/]+)$/);
  if (wsDelete && request.method === "DELETE") {
    const key = parseWorkspaceKey(wsDelete[1]);
    if (!key) return json({ error: "bad username" }, 400);
    const stub = env.Workspace.getByName(key);
    const url = new URL(request.url);
    url.pathname = "/internal/admin/delete";
    return stub.fetch(new Request(url, { method: "POST", headers: { "x-codeshare-admin": env.ADMIN_TOKEN, "x-codeshare-user": key } }));
  }

  // Delete every room that has nothing in it. Each room checks its own content before wiping.
  if (path === "/api/admin/clear-empty" && request.method === "POST") {
    const candidates = (await env.Directory.getByName("main").list()).filter(
      (r) => r.people === 0 && r.images === 0 && r.files === 0,
    );
    let deleted = 0;
    for (let i = 0; i < candidates.length; i += 10) {
      const results = await Promise.all(
        candidates.slice(i, i + 10).map(async (r) => {
          const url = new URL(request.url);
          url.pathname = "/internal/admin/delete-if-empty";
          const stub = await getServerByName(env.Room, r.name);
          const res = await stub.fetch(new Request(url, { method: "POST", headers: { "x-codeshare-admin": env.ADMIN_TOKEN } }));
          return res.ok && ((await res.json()) as { deleted?: boolean }).deleted === true;
        }),
      );
      deleted += results.filter(Boolean).length;
    }
    return json({ deleted, checked: candidates.length }, 200);
  }

  // Short links: list, add or edit, delete.
  if (path === "/api/admin/links" && request.method === "GET") {
    return json({ links: await env.Directory.getByName("main").listLinks() }, 200);
  }
  if (path === "/api/admin/links" && request.method === "POST") {
    const body = (await request.json().catch(() => null)) as { slug?: unknown; url?: unknown; note?: unknown; expires?: unknown; from?: unknown } | null;
    if (!body) return json({ error: "bad request" }, 400);
    const slug = normalizeSlug(String(body.slug ?? ""));
    if (!slug) return json({ error: "Give the link a name (letters, numbers and dashes)" }, 400);
    const target = checkTarget(String(body.url ?? ""), new URL(request.url).host);
    if ("error" in target) return json(target, 400);
    const expires = typeof body.expires === "number" && Number.isFinite(body.expires) ? body.expires : null;
    const note = String(body.note ?? "").trim().slice(0, LINK_LIMITS.noteLen);
    const from = typeof body.from === "string" ? body.from : null;
    const error = await env.Directory.getByName("main").saveLink({ slug, url: target.url, note, expires }, from);
    return error ? json({ error }, 409) : json({ ok: true, slug }, 200);
  }
  const linkDelete = path.match(/^\/api\/admin\/links\/([a-z0-9-]+)$/);
  if (linkDelete && request.method === "DELETE") {
    await env.Directory.getByName("main").deleteLink(linkDelete[1]);
    return json({ ok: true }, 200);
  }

  const action = path.match(/^\/api\/admin\/rooms\/([^/]+)\/(end|delete|lock|pin)$/);
  if (action && request.method === "POST") {
    const room = roomFromPath(action[1]);
    if (!room) return json({ error: "bad room" }, 400);
    const url = new URL(request.url);
    url.pathname = `/internal/admin/${action[2]}`;
    const headers = new Headers({ "x-codeshare-admin": env.ADMIN_TOKEN });
    const contentType = request.headers.get("Content-Type");
    if (contentType) headers.set("Content-Type", contentType);
    const stub = await getServerByName(env.Room, room);
    return stub.fetch(new Request(url, { method: "POST", headers, body: action[2] === "lock" || action[2] === "pin" ? request.body : undefined }));
  }
  return json({ error: "not found" }, 404);
}
