// Pass files/images between tools or send multi-file projects straight into a new live Code Room or Python Playground.
import { randomRoomName } from "../../shared/limits";

const DB = "codeshare-handoff";
const STORE = "blobs";
const ROOM_SEED_KEY = "codeshare.roomSeed";

export type SeedFile = { name: string; content: string };
export type HandoffPyProject = {
  label?: string;
  files: SeedFile[];
  assets: { name: string; mime: string; bytes: ArrayBuffer }[];
};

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

/** Stage a multi-file Python project (e.g. from /admin inspect) and open it in /tools/python. */
export async function sendProjectToPython(project: HandoffPyProject, newTab = false) {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ ...project, at: Date.now() }, "python-project");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // IndexedDB unavailable
  }
  if (newTab) window.open("/tools/python", "_blank", "noopener");
  else location.href = "/tools/python";
}

export async function takeHandoffPythonProject(): Promise<HandoffPyProject | null> {
  try {
    const db = await openDb();
    const record = await new Promise<(HandoffPyProject & { at: number }) | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const get = store.get("python-project");
      get.onsuccess = () => {
        store.delete("python-project");
        resolve(get.result as (HandoffPyProject & { at: number }) | undefined);
      };
      get.onerror = () => reject(get.error);
    });
    db.close();
    if (!record || Date.now() - record.at > 5 * 60_000) return null;
    return { label: record.label, files: record.files, assets: record.assets };
  } catch {
    return null;
  }
}

export type HandoffWebProject = { label?: string; html: string; css: string; js: string };

/** Stage a Web Playground project (e.g. from /admin inspect) and open /tools/web. */
export async function sendProjectToWeb(project: HandoffWebProject, newTab = false) {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ ...project, at: Date.now() }, "web-project");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // IndexedDB unavailable
  }
  if (newTab) window.open("/tools/web", "_blank", "noopener");
  else location.href = "/tools/web";
}

export async function takeHandoffWebProject(): Promise<HandoffWebProject | null> {
  try {
    const db = await openDb();
    const record = await new Promise<(HandoffWebProject & { at: number }) | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const get = store.get("web-project");
      get.onsuccess = () => {
        store.delete("web-project");
        resolve(get.result as (HandoffWebProject & { at: number }) | undefined);
      };
      get.onerror = () => reject(get.error);
    });
    db.close();
    if (!record || Date.now() - record.at > 5 * 60_000) return null;
    return { label: record.label, html: record.html, css: record.css, js: record.js };
  } catch {
    return null;
  }
}

export type HandoffCppProject = {
  label: string;
  files: { name: string; content: string }[];
};

export async function sendProjectToCpp(project: HandoffCppProject, newTab = false) {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ ...project, at: Date.now() }, "cpp-project");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // IndexedDB unavailable
  }
  if (newTab) window.open("/tools/cpp", "_blank", "noopener");
  else location.href = "/tools/cpp";
}

export async function takeHandoffCppProject(): Promise<HandoffCppProject | null> {
  try {
    const db = await openDb();
    const record = await new Promise<(HandoffCppProject & { at: number }) | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const get = store.get("cpp-project");
      get.onsuccess = () => {
        store.delete("cpp-project");
        resolve(get.result as (HandoffCppProject & { at: number }) | undefined);
      };
      get.onerror = () => reject(get.error);
    });
    db.close();
    if (!record || Date.now() - record.at > 5 * 60_000) return null;
    return { label: record.label, files: record.files };
  } catch {
    return null;
  }
}

/** Open a brand-new live Code Room seeded with one or more files (used by Fork Room and /tools). */
export function openProjectInRoom(files: SeedFile[]) {
  const room = randomRoomName();
  const safe = files.length ? files : [{ name: "notes.md", content: "" }];
  try {
    sessionStorage.setItem(ROOM_SEED_KEY, JSON.stringify({ room, files: safe, at: Date.now() }));
  } catch {
    // storage disabled
  }
  location.href = `/${room}`;
}

export function openCodeInRoom(fileName: string, code: string) {
  openProjectInRoom([{ name: fileName, content: code }]);
}

/** Consume any pending seed for this room (only within 2 minutes of creation). */
export function takeRoomSeed(room: string): SeedFile[] | null {
  try {
    const raw = sessionStorage.getItem(ROOM_SEED_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as { room?: string; files?: SeedFile[]; fileName?: string; code?: string; at?: number };
    if (data.room !== room) return null;
    sessionStorage.removeItem(ROOM_SEED_KEY);
    if (!data.at || Date.now() - data.at > 2 * 60_000) return null;
    if (Array.isArray(data.files) && data.files.length > 0) return data.files;
    if (data.fileName && typeof data.code === "string") return [{ name: data.fileName, content: data.code }];
    return null;
  } catch {
    return null;
  }
}
