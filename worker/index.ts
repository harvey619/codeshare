import { getServerByName, routePartykitRequest } from "partyserver";
import { LIMITS, isReservedRoom, normalizeRoomName, normalizeUsername } from "../shared/limits";
import { handleAdmin } from "./admin";
import { Directory } from "./directory";
import { allow, clientKey, hashKey } from "./guard";
import { json, refuseUpload, roomFromPath, tooLarge } from "./http";
import { openShortLink } from "./links";
import { Room } from "./room";
import { Workspace } from "./workspace";
import { makeViewToken, readViewToken } from "./viewToken";

export { Directory, Room, Workspace };

const ROOM_API = /^\/api\/rooms\/([^/]+)\/(images|files|history|explain)(?:\/[0-9a-f-]+)?$/;
const PLAYGROUND_API = /^\/api\/(playground|web-playground|cpp-playground)\/([^/]+)\/(load|save)$/;
const VIEW_LINK = /^\/api\/rooms\/([^/]+)\/view-link$/;
const VIEW_SOCKET = /^\/parties\/view\/([A-Za-z0-9_-]+)$/;
const VIEW_API = /^\/api\/view\/([A-Za-z0-9_-]+)\/((?:images|files)\/[0-9a-f-]+)$/;
const ROOM_SOCKET = /^\/parties\/room\/[a-z0-9-]{1,40}$/;

/** Forward a request to a room's Durable Object under a rewritten path, optionally read-only. */
async function toRoom(env: Env, room: string, request: Request, path: string, viewOnly: boolean) {
  const url = new URL(request.url);
  url.pathname = path;
  const forwarded = new Request(url, request);
  forwarded.headers.delete("x-codeshare-view");
  if (viewOnly) forwarded.headers.set("x-codeshare-view", "1");
  const stub = await getServerByName(env.Room, room);
  return stub.fetch(forwarded);
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;

    if (path.startsWith("/api/admin/")) return handleAdmin(request, env, path);
    if (path === "/go" || path.startsWith("/go/")) return openShortLink(env, path);

    const visitor = clientKey(request.headers.get("cf-connecting-ip"));
    if (path.startsWith("/parties/") && !(await allow(env.SOCKETS, visitor))) {
      return json({ error: "Too many connections from this network, wait a minute" }, 429);
    }

    // View-only links: the token decrypts to the room; the browser never learns its name.
    const viewSocket = path.match(VIEW_SOCKET);
    const viewApi = path.match(VIEW_API);
    if (viewSocket || viewApi) {
      if (!env.VIEW_KEY) return json({ error: "view links are not set up" }, 503);
      const room = await readViewToken(env.VIEW_KEY, (viewSocket ?? viewApi)![1]);
      if (!room || !normalizeRoomName(room)) return json({ error: "bad link" }, 404);
      if (viewSocket) return toRoom(env, room, request, `/parties/room/${room}`, true);
      if (request.method !== "GET") return json({ error: "view only" }, 405);
      return toRoom(env, room, request, `/api/rooms/${room}/${viewApi![2]}`, true);
    }

    if (path.startsWith("/parties/") && (!ROOM_SOCKET.test(path) || isReservedRoom(path.split("/")[3]))) {
      return json({ error: "bad room" }, 400);
    }

    const viewLink = path.match(VIEW_LINK);
    if (viewLink) {
      const room = roomFromPath(viewLink[1]);
      if (!room) return json({ error: "bad room" }, 400);
      if (!env.VIEW_KEY) return json({ error: "view links are not set up" }, 503);
      return json({ token: await makeViewToken(env.VIEW_KEY, room) }, 200);
    }

    const pgMatch = path.match(PLAYGROUND_API);
    if (pgMatch) {
      const kind = pgMatch[1];
      let user: string | null = null;
      try { user = normalizeUsername(decodeURIComponent(pgMatch[2])); } catch { user = null; }
      if (!user) return json({ error: "Username must be 2–24 letters, numbers, - or _" }, 400);
      if (!(await allow(env.UPLOADS, visitor))) return json({ error: "Too many requests, wait a minute" }, 429);
      if (pgMatch[3] === "save") {
        const bytes = Number(request.headers.get("Content-Length") ?? 0);
        if (bytes > LIMITS.workspaceMaxAssetBytes * 2) return refuseUpload(request, 413, "Project is too large to save");
        if (bytes > 0) {
          const who = visitor === null ? null : await hashKey(visitor);
          const refused = await env.Directory.getByName("main").reserveUpload(who, bytes);
          if (refused) return refuseUpload(request, refused.status, refused.error);
        }
      }
      const key = kind === "web-playground" ? `web:${user}` : kind === "cpp-playground" ? `cpp:${user}` : user;
      const stub = env.Workspace.getByName(key);
      const forwarded = new Request(request);
      forwarded.headers.set("x-codeshare-user", key);
      return stub.fetch(forwarded);
    }

    const match = path.match(ROOM_API);
    if (match) {
      const room = roomFromPath(match[1]);
      if (!room) return json({ error: "bad room" }, 400);
      const kind = match[2];
      if (request.method === "POST" && kind === "explain" && !(await allow(env.EXPLAINS, visitor))) {
        return json({ error: "Explain is busy for this network, try again in a minute" }, 429);
      }
      if (request.method === "POST" && (kind === "images" || kind === "files")) {
        if (!(await allow(env.UPLOADS, visitor))) return refuseUpload(request, 429, "Too many uploads, wait a minute");
        const bytes = Number(request.headers.get("Content-Length"));
        if (!Number.isSafeInteger(bytes) || bytes <= 0) return json({ error: "Upload size missing" }, 411);
        if (kind === "images" && bytes > LIMITS.imageBytes) return tooLarge(request, "Image too large");
        if (kind === "files" && bytes > LIMITS.fileBytes) return tooLarge(request, `File too large (${LIMITS.fileBytes / 1e6} MB max)`);
        const who = visitor === null ? null : await hashKey(visitor);
        const refused = await env.Directory.getByName("main").reserveUpload(who, bytes);
        if (refused) return refuseUpload(request, refused.status, refused.error);
      }
      return toRoom(env, room, request, path, false);
    }

    return (await routePartykitRequest(request, env)) ?? new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
