import { DEFAULT_ROOM, normalizeRoomName } from "../shared/limits";

export function resolveRoom(): string {
  let raw = "";
  try {
    raw = decodeURIComponent(location.pathname.slice(1));
  } catch {
    // malformed URL like /%E0, treat as empty
  }
  // harveycodes.com (or a name with nothing usable in it) opens the shared room, so a
  // class can all type the bare domain and land on the same page.
  const room = normalizeRoomName(raw) ?? DEFAULT_ROOM;
  if (location.pathname !== `/${room}`) {
    history.replaceState(null, "", `/${room}`);
  }
  return room;
}

export function classReturnPath(): string | null {
  try {
    const path = sessionStorage.getItem("class.path");
    if (!path) return null;
    if (/^\/view\/[A-Za-z0-9_-]+$/.test(path)) return path;
    const name = path.slice(1);
    return path.startsWith("/") && normalizeRoomName(name) === name ? path : null;
  } catch {
    return null;
  }
}

const RECENT_ROOMS_KEY = "codeshare.recentRooms";

export function rememberRoom(room: string) {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_ROOMS_KEY) ?? "[]");
    const list = Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string") : [];
    const next = [room, ...list.filter((s) => s !== room)].slice(0, 8);
    localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function loadRecentRooms(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_ROOMS_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
}
