import { DurableObject } from "cloudflare:workers";
import { LIMITS, isValidPin } from "../shared/limits";
import { json } from "./http";

const MAX_PIN_FAILS = 10;
const LOCKOUT_MS = 5 * 60_000;

async function hashPin(pin: string, saltHex: string): Promise<ArrayBuffer> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(saltHex), iterations: 50_000, hash: "SHA-256" },
    key,
    256,
  );
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function cleanFileName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .map((s) => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, ""))
    .filter(Boolean)
    .join("/")
    .slice(0, 60);
  return cleaned || null;
}

/** One SQLite-backed Durable Object per student username for Python playground saves. */
export class Workspace extends DurableObject<Env> {
  private fails = 0;
  private lockedUntil = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.createTables();
  }

  private createTables() {
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS auth (id INTEGER PRIMARY KEY CHECK (id = 1), pin_salt TEXT NOT NULL, pin_hash TEXT NOT NULL, updated_at INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, content TEXT NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS assets (name TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BLOB NOT NULL)");
  }

  private getAuth() {
    return this.ctx.storage.sql.exec("SELECT pin_salt, pin_hash, updated_at FROM auth WHERE id = 1").toArray()[0] as
      | { pin_salt: string; pin_hash: string; updated_at: number }
      | undefined;
  }

  private async verifyPin(pin: string, auth: { pin_salt: string; pin_hash: string }): Promise<boolean> {
    // An empty pin_hash means the teacher reset the PIN; accept any valid new PIN.
    if (!auth.pin_hash) return true;
    if (Date.now() < this.lockedUntil) return false;
    const derived = new Uint8Array(await hashPin(pin, auth.pin_salt));
    const stored = fromHex(auth.pin_hash);
    const ok = derived.byteLength === stored.byteLength && crypto.subtle.timingSafeEqual(derived, stored);
    if (ok) {
      this.fails = 0;
      this.lockedUntil = 0;
    } else if (++this.fails >= MAX_PIN_FAILS) {
      this.lockedUntil = Date.now() + LOCKOUT_MS;
    }
    return ok;
  }

  private async reportToDirectory(username: string) {
    const sql = this.ctx.storage.sql;
    const files = sql.exec("SELECT COUNT(*) AS n FROM files").one().n as number;
    const assets = sql.exec("SELECT COUNT(*) AS n FROM assets").one().n as number;
    const auth = this.getAuth();
    if (!auth && files === 0 && assets === 0) {
      await this.env.Directory.getByName("main").removeWorkspace(username);
      return;
    }
    await this.env.Directory.getByName("main").reportWorkspace(username, {
      files,
      assets,
      size: sql.databaseSize,
      updated: auth?.updated_at ?? Date.now(),
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const username = request.headers.get("x-codeshare-user") ?? "";

    // Teacher admin routes (never publicly reachable).
    const admin = url.pathname.match(/^\/internal\/admin\/(inspect|reset-pin|delete)$/);
    if (admin) {
      if (!this.env.ADMIN_TOKEN || request.headers.get("x-codeshare-admin") !== this.env.ADMIN_TOKEN) {
        return json({ error: "forbidden" }, 403);
      }
      if (admin[1] === "inspect") {
        const auth = this.getAuth();
        const files = this.ctx.storage.sql
          .exec("SELECT name, content FROM files ORDER BY name")
          .toArray()
          .map((r) => ({ name: r.name as string, content: r.content as string }));
        const assets = this.ctx.storage.sql
          .exec("SELECT name, mime, bytes FROM assets ORDER BY name")
          .toArray()
          .map((r) => ({
            name: r.name as string,
            mime: r.mime as string,
            b64: bytesToBase64(new Uint8Array(r.bytes as ArrayBuffer)),
          }));
        return json({ username, files, assets, updatedAt: auth?.updated_at ?? null }, 200);
      }
      if (admin[1] === "reset-pin") {
        const auth = this.getAuth();
        if (auth) {
          this.ctx.storage.sql.exec("UPDATE auth SET pin_hash = '', pin_salt = '' WHERE id = 1");
          this.fails = 0;
          this.lockedUntil = 0;
        }
        return json({ ok: true }, 200);
      }
      await this.ctx.storage.deleteAll();
      this.createTables();
      this.fails = 0;
      this.lockedUntil = 0;
      if (username) await this.env.Directory.getByName("main").removeWorkspace(username);
      return json({ ok: true }, 200);
    }

    if (request.method !== "POST") return json({ error: "method not allowed" }, 405);
    const action = url.pathname.endsWith("/save") ? "save" : url.pathname.endsWith("/load") ? "load" : null;
    if (!action) return json({ error: "not found" }, 404);

    let body: { pin?: unknown; files?: unknown; assets?: unknown };
    try {
      body = await request.json();
    } catch {
      return json({ error: "Expected JSON" }, 400);
    }
    const pin = typeof body.pin === "string" ? body.pin.trim() : "";
    if (!isValidPin(pin)) return json({ error: "Enter a 4 to 8 digit PIN" }, 400);

    const auth = this.getAuth();
    if (auth && Date.now() < this.lockedUntil) {
      return json({ error: "Too many wrong PIN attempts. Wait 5 minutes or ask your teacher to reset it." }, 429);
    }

    if (action === "load") {
      if (!auth) return json({ exists: false }, 200);
      const pinReset = !auth.pin_hash;
      if (!(await this.verifyPin(pin, auth))) return json({ error: `Wrong PIN for ${username}` }, 401);
      // If the teacher reset the PIN, adopt the student's new PIN right away.
      if (pinReset) {
        const salt = toHex(crypto.getRandomValues(new Uint8Array(16)).buffer);
        const hash = toHex(await hashPin(pin, salt));
        this.ctx.storage.sql.exec("UPDATE auth SET pin_salt = ?, pin_hash = ? WHERE id = 1", salt, hash);
      }
      const files = this.ctx.storage.sql
        .exec("SELECT name, content FROM files ORDER BY name")
        .toArray()
        .map((r) => ({ name: r.name as string, content: r.content as string }));
      const assets = this.ctx.storage.sql
        .exec("SELECT name, mime, bytes FROM assets ORDER BY name")
        .toArray()
        .map((r) => ({
          name: r.name as string,
          mime: r.mime as string,
          b64: bytesToBase64(new Uint8Array(r.bytes as ArrayBuffer)),
        }));
      return json({ exists: true, files, assets, updatedAt: auth.updated_at, pinReset }, 200);
    }

    // action === "save"
    if (auth && !(await this.verifyPin(pin, auth))) return json({ error: `Wrong PIN for ${username}` }, 401);

    const rawFiles = Array.isArray(body.files) ? body.files : [];
    const rawAssets = Array.isArray(body.assets) ? body.assets : [];
    if (rawFiles.length === 0 || rawFiles.length > LIMITS.workspaceMaxFiles) {
      return json({ error: `Save between 1 and ${LIMITS.workspaceMaxFiles} code/text files` }, 400);
    }
    if (rawAssets.length > LIMITS.workspaceMaxAssets) {
      return json({ error: `Up to ${LIMITS.workspaceMaxAssets} images/sounds per student` }, 400);
    }

    const files: { name: string; content: string }[] = [];
    let textBytes = 0;
    for (const item of rawFiles) {
      const name = cleanFileName((item as { name?: unknown })?.name);
      const content = typeof (item as { content?: unknown })?.content === "string" ? (item as { content: string }).content : null;
      if (!name || content === null) return json({ error: "Invalid file entry" }, 400);
      textBytes += content.length;
      if (textBytes > LIMITS.workspaceMaxTextBytes) return json({ error: "Code files are too large (300 KB max)" }, 413);
      files.push({ name, content });
    }

    const assets: { name: string; mime: string; bytes: Uint8Array }[] = [];
    let assetBytes = 0;
    for (const item of rawAssets) {
      const name = cleanFileName((item as { name?: unknown })?.name);
      const mime = typeof (item as { mime?: unknown })?.mime === "string" ? (item as { mime: string }).mime.slice(0, 60) : "application/octet-stream";
      const b64 = typeof (item as { b64?: unknown })?.b64 === "string" ? (item as { b64: string }).b64 : null;
      if (!name || b64 === null) return json({ error: "Invalid asset entry" }, 400);
      const bytes = base64ToBytes(b64);
      if (!bytes) return json({ error: `Couldn't decode ${name}` }, 400);
      assetBytes += bytes.byteLength;
      if (assetBytes > LIMITS.workspaceMaxAssetBytes) {
        return json({ error: `Assets exceed ${LIMITS.workspaceMaxAssetBytes / 1e6} MB limit per student` }, 413);
      }
      assets.push({ name, mime, bytes });
    }

    const now = Date.now();
    const sql = this.ctx.storage.sql;
    if (!auth || !auth.pin_hash) {
      const salt = toHex(crypto.getRandomValues(new Uint8Array(16)).buffer);
      const hash = toHex(await hashPin(pin, salt));
      sql.exec(
        "INSERT INTO auth (id, pin_salt, pin_hash, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET pin_salt = excluded.pin_salt, pin_hash = excluded.pin_hash, updated_at = excluded.updated_at",
        salt, hash, now,
      );
    } else {
      sql.exec("UPDATE auth SET updated_at = ? WHERE id = 1", now);
    }

    sql.exec("DELETE FROM files");
    for (const f of files) sql.exec("INSERT INTO files (name, content) VALUES (?, ?)", f.name, f.content);
    sql.exec("DELETE FROM assets");
    for (const a of assets) sql.exec("INSERT INTO assets (name, mime, bytes) VALUES (?, ?, ?)", a.name, a.mime, a.bytes);

    if (username) await this.reportToDirectory(username);
    return json({ ok: true, updatedAt: now }, 200);
  }
}
