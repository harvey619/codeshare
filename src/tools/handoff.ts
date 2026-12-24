// Pass files/images between tools or send code straight into a new live Code Room.
import { randomRoomName } from "../../shared/limits";

const DB = "codeshare-handoff";
const STORE = "blobs";
const ROOM_SEED_KEY = "codeshare.roomSeed";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Store an image blob in IndexedDB and jump to another image tool (/tools/crop, /tools/image, /tools/bg). */
export async function sendImageToTool(blob: Blob, name: string, targetSlug: "crop" | "image" | "bg") {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ blob, name, at: Date.now() }, targetSlug);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // IndexedDB unavailable in restricted contexts
  }
  location.href = `/tools/${targetSlug}`;
}

/** Read and clear a handed-off image for this tool, if one was sent within the last 5 minutes. */
export async function takeHandoffImage(slug: "crop" | "image" | "bg"): Promise<File | null> {
  try {
    const db = await openDb();
    const record = await new Promise<{ blob: Blob; name: string; at: number } | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const get = store.get(slug);
      get.onsuccess = () => {
        store.delete(slug);
        resolve(get.result as { blob: Blob; name: string; at: number } | undefined);
      };
      get.onerror = () => reject(get.error);
    });
    db.close();
    if (!record || Date.now() - record.at > 5 * 60_000) return null;
    return new File([record.blob], record.name, { type: record.blob.type || "image/png" });
  } catch {
    return null;
  }
}

/** Open a brand-new live Code Room seeded with a file from a tool (e.g. Python Playground or Markdown). */
export function openCodeInRoom(fileName: string, code: string) {
  const room = randomRoomName();
  try {
    sessionStorage.setItem(ROOM_SEED_KEY, JSON.stringify({ room, fileName, code, at: Date.now() }));
  } catch {
    // storage disabled
  }
  location.href = `/${room}`;
}

/** Consume any pending seed for this room (only within 2 minutes of creation). */
export function takeRoomSeed(room: string): { fileName: string; code: string } | null {
  try {
    const raw = sessionStorage.getItem(ROOM_SEED_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as { room?: string; fileName?: string; code?: string; at?: number };
    if (data.room !== room || !data.fileName || typeof data.code !== "string") return null;
    sessionStorage.removeItem(ROOM_SEED_KEY);
    if (!data.at || Date.now() - data.at > 2 * 60_000) return null;
    return { fileName: data.fileName, code: data.code };
  } catch {
    return null;
  }
}
