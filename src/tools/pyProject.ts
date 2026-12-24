// Multi-file Python playground project model + browser persistence (localStorage + IndexedDB for binary assets).
import { buildZip } from "../../shared/zip";
import { PY_EXAMPLES } from "./pyExamples";

export type PyTextFile = { name: string; content: string };
export type PyAsset = { name: string; mime: string; bytes: Uint8Array };
export type PyProject = { files: PyTextFile[]; assets: PyAsset[]; active: string };

export const MAX_PY_FILES = 15;
export const MAX_PY_ASSETS = 15;
export const MAX_PY_ASSET_BYTES = 2_000_000;
export const MAX_PY_TOTAL_ASSETS = 5_000_000;

const LEGACY_KEY = "tools.python";
const FILES_KEY = "tools.python.project.v1";
const ASSET_DB = "codeshare-py-assets";
const ASSET_STORE = "assets";

const TEXT_EXTS = new Set(["py", "txt", "json", "csv", "tsv", "md", "ini", "cfg", "toml", "yaml", "yml", "xml", "html", "css"]);

export function isTextFile(file: { name: string; type?: string }): boolean {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (TEXT_EXTS.has(ext)) return true;
  return Boolean(file.type && (file.type.startsWith("text/") || file.type === "application/json"));
}

export function cleanProjectFileName(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .map((seg) => seg.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, ""))
    .filter(Boolean)
    .join("/")
    .slice(0, 60);
  return cleaned || null;
}

export function defaultProject(): PyProject {
  return {
    files: [{ name: "main.py", content: PY_EXAMPLES[0].code }],
    assets: [],
    active: "main.py",
  };
}

export function loadLocalTextProject(): { files: PyTextFile[]; active: string } {
  try {
    const raw = localStorage.getItem(FILES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { files?: unknown; active?: unknown };
      if (Array.isArray(parsed.files) && parsed.files.length > 0) {
        const files = parsed.files
          .filter((f): f is PyTextFile => Boolean(f && typeof f.name === "string" && typeof f.content === "string"))
          .slice(0, MAX_PY_FILES);
        if (files.length > 0) {
          const active = typeof parsed.active === "string" && files.some((f) => f.name === parsed.active) ? parsed.active : files[0].name;
          return { files, active };
        }
      }
    }
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy !== null) {
      return { files: [{ name: "main.py", content: legacy }], active: "main.py" };
    }
  } catch {
    // storage disabled
  }
  const def = defaultProject();
  return { files: def.files, active: def.active };
}

export function saveLocalTextProject(files: PyTextFile[], active: string) {
  try {
    localStorage.setItem(FILES_KEY, JSON.stringify({ files, active }));
    const main = files.find((f) => f.name === active) ?? files[0];
    if (main) localStorage.setItem(LEGACY_KEY, main.content);
  } catch {
    // storage disabled or full
  }
}

function openAssetDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(ASSET_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(ASSET_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadLocalAssets(): Promise<PyAsset[]> {
  try {
    const db = await openAssetDb();
    const list = await new Promise<PyAsset[]>((resolve, reject) => {
      const tx = db.transaction(ASSET_STORE, "readonly");
      const req = tx.objectStore(ASSET_STORE).get("list");
      req.onsuccess = () => {
        const raw = req.result as { name: string; mime: string; bytes: ArrayBuffer }[] | undefined;
        resolve(Array.isArray(raw) ? raw.map((a) => ({ name: a.name, mime: a.mime, bytes: new Uint8Array(a.bytes) })) : []);
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
    return list;
  } catch {
    return [];
  }
}

export async function saveLocalAssets(assets: PyAsset[]): Promise<void> {
  try {
    const db = await openAssetDb();
    const payload = assets.map((a) => ({ name: a.name, mime: a.mime, bytes: a.bytes.slice().buffer }));
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(ASSET_STORE, "readwrite");
      tx.objectStore(ASSET_STORE).put(payload, "list");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // IndexedDB unavailable
  }
}

export function exportProjectZip(files: PyTextFile[], assets: PyAsset[]): Uint8Array<ArrayBuffer> {
  return buildZip([
    ...files.map((f) => ({ name: f.name, content: f.content })),
    ...assets.map((a) => ({ name: a.name, content: a.bytes })),
  ]);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export type CloudSession = { username: string; pin: string; savedAt: number | null };
export type CloudKind = "python" | "web" | "cpp";

export async function saveWorkspaceCloud(
  session: CloudSession,
  files: PyTextFile[],
  assets: PyAsset[],
  kind: CloudKind = "python",
): Promise<number> {
  const prefix = kind === "web" ? "/api/web-playground" : kind === "cpp" ? "/api/cpp-playground" : "/api/playground";
  const res = await fetch(`${prefix}/${encodeURIComponent(session.username)}/save`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      pin: session.pin,
      files,
      assets: assets.map((a) => ({ name: a.name, mime: a.mime, b64: bytesToBase64(a.bytes) })),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; updatedAt?: number };
  if (!res.ok) throw new Error(data.error ?? "Couldn't save your project");
  return data.updatedAt ?? Date.now();
}
