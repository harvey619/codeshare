import { type Connection, type ConnectionContext, type WSMessage } from "partyserver";
import { YServer } from "y-partyserver";
import * as Y from "yjs";
import { LIMITS, TokenBucket } from "../shared/limits";
import { sniffImageType } from "./images";
import { json, refuseUpload, sanitizeFileName, sseToText, tooLarge } from "./http";
import {
  SERVER_UPLOAD_ORIGIN,
  isDocBlank,
  parseImageDim,
  reconcileUploadArray,
  removeUploadFromArray,
  summarizeDoc,
  wipeDoc,
} from "./roomLogic";

const EXPLAIN_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const EXPLAIN_PROMPT = `You are a patient programming teacher helping beginners in a small coding class.
Explain what the code does in plain English: first one or two sentences on its overall purpose,
then a short step-by-step walkthrough. If you spot a bug or a likely mistake, mention it briefly at the end.
Use short paragraphs, bullet points and \`inline code\`. Keep it under 250 words. Do not rewrite the whole program.`;

export class Room extends YServer<Env> {
  static options = { hibernate: true };
  static callbackOptions = { debounceWait: 5000, debounceMaxWait: 15000 };

  uploads = new TokenBucket(LIMITS.uploadsPerMin / 60, LIMITS.uploadsPerMin);
  explains = new TokenBucket(1 / 60, 5); // 5 at once, then one a minute per room
  checkpoints = new TokenBucket(6 / 60, 6);
  lastEdit: number | null = null;
  reportTimer: ReturnType<typeof setTimeout> | null = null;
  buckets = new Map<string, TokenBucket>();

  /** Tell the admin directory how this room is doing (debounced: joins and leaves come in bursts). */
  reportSoon() {
    if (this.reportTimer) return;
    this.reportTimer = setTimeout(() => {
      this.reportTimer = null;
      this.report().catch((err) => console.error("directory report failed", err));
    }, 1000);
  }

  async report() {
    const sql = this.ctx.storage.sql;
    const count = (table: string) => sql.exec(`SELECT COUNT(*) AS n FROM ${table}`).one().n as number;
    const directory = this.env.Directory.getByName("main");
    const people = [...this.getConnections()].filter((c) => c.readyState === WebSocket.OPEN).length;
    const pinned = this.getFlag("pinned");
    const locked = this.getFlag("locked");
    if (people === 0 && !pinned && !locked && count("snapshot") === 0 && count("files") === 0 && count("images") === 0) {
      await directory.remove(this.name);
      return;
    }
    const expires = await this.ctx.storage.getAlarm();
    await directory.report(this.name, {
      size: sql.databaseSize,
      people,
      images: count("images"),
      files: count("files"),
      lastEdit: this.lastEdit ?? (expires ? expires - LIMITS.roomTtlMs : null),
      expires: pinned ? null : expires,
      pinned,
      locked,
    });
  }

  onConnect(conn: Connection, ctx: ConnectionContext) {
    if ([...this.getConnections()].length > LIMITS.connsPerRoom) {
      conn.close(1013, "room-full");
      return;
    }
    if (ctx.request.headers.get("x-codeshare-view") === "1") conn.setState({ readOnly: true });
    this.reportSoon();
    return super.onConnect(conn, ctx);
  }

  onMessage(conn: Connection, message: WSMessage) {
    const size = typeof message === "string" ? message.length : message.byteLength;
    if (size > LIMITS.msgBytes) {
      conn.close(1009, "message-too-large");
      return;
    }
    let bucket = this.buckets.get(conn.id);
    if (!bucket) {
      bucket = new TokenBucket(LIMITS.msgsPerSec, LIMITS.msgBurst);
      this.buckets.set(conn.id, bucket);
    }
    if (!bucket.take()) {
      conn.close(1008, "rate-limited");
      return;
    }
    return super.onMessage(conn, message);
  }

  isReadOnly(conn: Connection) {
    return (conn.state as { readOnly?: boolean } | null)?.readOnly === true || this.getFlag("locked");
  }

  onClose(conn: Connection, code: number, reason: string, wasClean: boolean) {
    this.buckets.delete(conn.id);
    if (this.reportTimer) clearTimeout(this.reportTimer);
    this.reportTimer = null;
    this.reportSoon();
    return super.onClose(conn, code, reason, wasClean);
  }

  /** Nobody here, not pinned, no images or files, and every file tab is blank (only whitespace). */
  isEmpty() {
    if (this.getFlag("pinned")) return false;
    const sql = this.ctx.storage.sql;
    if ([...this.getConnections()].some((c) => c.readyState === WebSocket.OPEN)) return false;
    const n = (table: string) => sql.exec(`SELECT COUNT(*) AS n FROM ${table}`).one().n as number;
    if (n("images") > 0 || n("files") > 0) return false;
    return isDocBlank(this.document);
  }

  /** Erase everything (expiry or the admin's Delete) and disconnect everyone with `code`. */
  async wipe(code: number, reason: string) {
    const name = this.name;
    for (const conn of this.getConnections()) conn.close(code, reason);
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.createTables();
    this.lastEdit = null;
    wipeDoc(this.document);
    await this.env.Directory.getByName("main").remove(name);
  }

  async onAlarm() {
    await this.wipe(4000, "expired");
  }

  createTables() {
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), state BLOB)");
    sql.exec("CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, mime TEXT, bytes BLOB, created_at INTEGER)");
    sql.exec("CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT, size INTEGER, created_at INTEGER)");
    sql.exec("CREATE TABLE IF NOT EXISTS file_chunks (file_id TEXT, idx INTEGER, bytes BLOB, PRIMARY KEY (file_id, idx))");
    sql.exec("CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER, hash TEXT, summary TEXT, state BLOB)");
    sql.exec("CREATE TABLE IF NOT EXISTS room_flags (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  }

  getFlag(key: "pinned" | "locked"): boolean {
    const row = this.ctx.storage.sql.exec("SELECT value FROM room_flags WHERE key = ?", key).toArray()[0];
    return row?.value === "1";
  }

  setFlag(key: "pinned" | "locked", on: boolean) {
    if (on) this.ctx.storage.sql.exec("INSERT INTO room_flags (key, value) VALUES (?, '1') ON CONFLICT (key) DO UPDATE SET value = '1'", key);
    else this.ctx.storage.sql.exec("DELETE FROM room_flags WHERE key = ?", key);
  }

  syncLockToDoc() {
    const want = this.getFlag("locked") ? "1" : "";
    const meta = this.document.getMap<string>("meta");
    if ((meta.get("locked") ?? "") !== want) {
      this.document.transact(() => {
        if (want) meta.set("locked", "1");
        else meta.delete("locked");
      }, SERVER_UPLOAD_ORIGIN);
    }
  }

  async onLoad() {
    this.createTables();
    this.ctx.storage.sql.exec("DELETE FROM file_chunks WHERE file_id NOT IN (SELECT id FROM files)");
    const row = this.ctx.storage.sql.exec("SELECT state FROM snapshot WHERE id = 1").toArray()[0];
    if (row) Y.applyUpdate(this.document, new Uint8Array(row.state as ArrayBuffer));
    this.reconcileUploads();
    this.syncLockToDoc();
    const prune = (_event: Y.YArrayEvent<unknown>, tr: Y.Transaction) => {
      if (tr.origin !== SERVER_UPLOAD_ORIGIN) this.reconcileUploads();
    };
    this.document.getArray("images").observe(prune);
    this.document.getArray("files").observe(prune);
    this.document.getMap("meta").observe((_event, tr) => {
      if (tr.origin !== SERVER_UPLOAD_ORIGIN) this.syncLockToDoc();
    });
  }

  reconcileUploads() {
    const sql = this.ctx.storage.sql;
    for (const table of ["images", "files"] as const) {
      const valid = new Set(sql.exec(`SELECT id FROM ${table}`).toArray().map((r) => r.id as string));
      reconcileUploadArray(this.document, table, valid);
    }
  }

  async persistSnapshot() {
    const state = Y.encodeStateAsUpdate(this.document);
    if (state.byteLength > LIMITS.docBytesHard) return null;
    this.ctx.storage.sql.exec(
      "INSERT INTO snapshot (id, state) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET state = excluded.state",
      state,
    );
    if (!this.getFlag("pinned")) await this.ctx.storage.setAlarm(Date.now() + LIMITS.roomTtlMs);
    this.lastEdit = Date.now();
    return state;
  }

  async onSave() {
    const state = await this.persistSnapshot();
    if (!state) {
      for (const conn of this.getConnections()) {
        this.sendCustomMessage(conn, "too-large");
        conn.close(1009, "too-large");
      }
      return;
    }
    await this.checkpoint(state, false);
    this.reportSoon();
  }

  async checkpoint(state: Uint8Array, force: boolean) {
    const sql = this.ctx.storage.sql;
    const last = sql.exec("SELECT created_at, hash FROM history ORDER BY id DESC LIMIT 1").toArray()[0];
    if (!force && last && Date.now() - (last.created_at as number) < LIMITS.historyEveryMs) return null;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", state));
    const hash = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (last && last.hash === hash) return null;
    sql.exec(
      "INSERT INTO history (created_at, hash, summary, state) VALUES (?, ?, ?, ?)",
      Date.now(), hash, JSON.stringify(summarizeDoc(this.document)), state,
    );
    sql.exec("DELETE FROM history WHERE id NOT IN (SELECT id FROM history ORDER BY id DESC LIMIT ?)", LIMITS.historyKeep);
    return sql.exec("SELECT last_insert_rowid() AS id").one().id as number;
  }

  async onRequest(request: Request) {
    const admin = new URL(request.url).pathname.match(/^\/internal\/admin\/(end|delete|delete-if-empty|lock|pin)$/);
    if (admin) {
      if (!this.env.ADMIN_TOKEN || request.headers.get("x-codeshare-admin") !== this.env.ADMIN_TOKEN) {
        return json({ error: "forbidden" }, 403);
      }
      if (admin[1] === "delete-if-empty") {
        if (!this.isEmpty()) {
          this.reportSoon();
          return json({ deleted: false }, 200);
        }
        await this.wipe(4002, "deleted");
        return json({ deleted: true }, 200);
      }
      if (admin[1] === "lock") {
        const body = (await request.json().catch(() => ({}))) as { locked?: unknown };
        const locked = Boolean(body.locked);
        this.setFlag("locked", locked);
        this.syncLockToDoc();
        await this.persistSnapshot();
        await this.report();
        return json({ ok: true, locked }, 200);
      }
      if (admin[1] === "pin") {
        const body = (await request.json().catch(() => ({}))) as { pinned?: unknown };
        const pinned = Boolean(body.pinned);
        this.setFlag("pinned", pinned);
        if (pinned) await this.ctx.storage.deleteAlarm();
        else await this.ctx.storage.setAlarm(Date.now() + LIMITS.roomTtlMs);
        await this.report();
        return json({ ok: true, pinned }, 200);
      }
      if (admin[1] === "delete") await this.wipe(4002, "deleted");
      else {
        for (const conn of this.getConnections()) conn.close(4001, "ended");
        this.reportSoon();
      }
      return json({ ok: true }, 200);
    }

    const [, kind, id] = new URL(request.url).pathname.match(/\/(images|files|history|explain)(?:\/([0-9a-f-]+))?$/) ?? [];
    if (kind === "images") return this.handleImage(request, id);
    if (kind === "files") return this.handleFile(request, id);
    if (kind === "history") return this.handleHistory(request, id);
    if (kind === "explain" && !id) return this.handleExplain(request);
    return json({ error: "not found" }, 404);
  }

  async handleImage(request: Request, id: string | undefined) {
    const sql = this.ctx.storage.sql;
    if (request.method === "GET" && id) {
      const row = sql.exec("SELECT mime, bytes FROM images WHERE id = ?", id).toArray()[0];
      if (!row) return json({ error: "not found" }, 404);
      return new Response(row.bytes as ArrayBuffer, {
        headers: {
          "Content-Type": row.mime as string,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=86400, immutable",
        },
      });
    }

    if (request.method === "POST" && !id) {
      if (this.getFlag("locked")) return refuseUpload(request, 403, "This room is locked");
      if (!this.uploads.take()) return json({ error: "Too many uploads, wait a minute" }, 429);
      const declared = Number(request.headers.get("Content-Length") ?? 0);
      if (declared > LIMITS.imageBytes) return tooLarge(request, "Image too large");
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength > LIMITS.imageBytes) return json({ error: "Image too large" }, 413);
      const mime = sniffImageType(bytes);
      if (!mime) return json({ error: "Only PNG, JPEG, WebP or GIF" }, 415);
      const count = sql.exec("SELECT COUNT(*) AS n FROM images").one().n as number;
      if (count >= LIMITS.imagesPerRoom) return json({ error: "This room is full of images" }, 413);

      const newId = crypto.randomUUID();
      const addedAt = Date.now();
      const meta = {
        id: newId,
        name: sanitizeFileName(request.headers.get("X-Image-Name") ?? "pasted image"),
        w: parseImageDim(request.headers.get("X-Image-Width")),
        h: parseImageDim(request.headers.get("X-Image-Height")),
        size: bytes.byteLength,
        addedAt,
      };
      sql.exec("INSERT INTO images (id, mime, bytes, created_at) VALUES (?, ?, ?, ?)", newId, mime, bytes, addedAt);
      this.document.transact(() => this.document.getArray("images").push([meta]), SERVER_UPLOAD_ORIGIN);
      await this.persistSnapshot();
      this.reportSoon();
      return json(meta, 201);
    }

    if (request.method === "DELETE" && id) {
      if (this.getFlag("locked")) return json({ error: "This room is locked" }, 403);
      const deleted = sql.exec("DELETE FROM images WHERE id = ?", id).rowsWritten;
      if (!deleted) return json({ error: "not found" }, 404);
      removeUploadFromArray(this.document, "images", id);
      await this.persistSnapshot();
      this.reportSoon();
      return json({ ok: true }, 200);
    }

    return json({ error: "method not allowed" }, 405);
  }

  async handleHistory(request: Request, id: string | undefined) {
    const sql = this.ctx.storage.sql;
    if (request.method === "GET" && !id) {
      const rows = sql.exec("SELECT id, created_at, summary FROM history ORDER BY id DESC").toArray();
      return json(rows.map((r) => ({ id: r.id, at: r.created_at, files: JSON.parse(r.summary as string) })), 200);
    }
    if (request.method === "GET" && id) {
      const row = sql.exec("SELECT state FROM history WHERE id = ?", Number(id)).toArray()[0];
      if (!row) return json({ error: "not found" }, 404);
      return new Response(row.state as ArrayBuffer, {
        headers: { "Content-Type": "application/octet-stream", "Cache-Control": "private, max-age=86400, immutable" },
      });
    }
    if (request.method === "POST" && !id) {
      if (this.getFlag("locked")) return json({ error: "This room is locked" }, 403);
      if (!this.checkpoints.take()) return json({ error: "Too many saves, wait a minute" }, 429);
      const saved = await this.checkpoint(Y.encodeStateAsUpdate(this.document), true);
      return json({ id: saved }, 201);
    }
    return json({ error: "method not allowed" }, 405);
  }

  async handleExplain(request: Request) {
    if (request.method !== "POST") return json({ error: "method not allowed" }, 405);
    let body: { code?: unknown; language?: unknown; file?: unknown };
    try {
      body = await request.json();
    } catch {
      return json({ error: "Expected JSON" }, 400);
    }
    const code = typeof body.code === "string" ? body.code : "";
    if (!code.trim()) return json({ error: "There's no code to explain" }, 400);
    if (code.length > LIMITS.explainChars) return json({ error: "That's too much code, select a smaller part" }, 413);
    const someoneEditing = [...this.getConnections()].some((c) => c.readyState === WebSocket.OPEN && !this.isReadOnly(c));
    if (!someoneEditing) return json({ error: "Open the room to use Explain" }, 403);
    if (!this.explains.take()) return json({ error: "Explain is busy for this room, try again in a minute" }, 429);

    const language = typeof body.language === "string" ? body.language.slice(0, 20) : "code";
    const file = typeof body.file === "string" ? body.file.slice(0, 40) : "";
    let upstream: ReadableStream<Uint8Array>;
    try {
      upstream = (await this.env.AI.run(EXPLAIN_MODEL as Parameters<Ai["run"]>[0], {
        messages: [
          { role: "system", content: EXPLAIN_PROMPT },
          { role: "user", content: `Explain this ${language}${file ? ` from ${file}` : ""}:\n\n\`\`\`\n${code}\n\`\`\`` },
        ],
        stream: true,
        max_tokens: 1200,
        chat_template_kwargs: { enable_thinking: false },
      } as never)) as unknown as ReadableStream<Uint8Array>;
    } catch (err) {
      console.error("explain failed", err);
      return json({ error: "The AI is unavailable right now (it may have hit today's free limit)" }, 503);
    }
    return new Response(upstream.pipeThrough(sseToText()), {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  async handleFile(request: Request, id: string | undefined) {
    const sql = this.ctx.storage.sql;
    if (request.method === "GET" && id) {
      const file = sql.exec("SELECT name, size FROM files WHERE id = ?", id).toArray()[0];
      if (!file) return json({ error: "not found" }, 404);
      const { readable, writable } = new FixedLengthStream(file.size as number);
      const pump = async () => {
        const writer = writable.getWriter();
        for (let idx = 0; ; idx++) {
          const row = sql.exec("SELECT bytes FROM file_chunks WHERE file_id = ? AND idx = ?", id, idx).toArray()[0];
          if (!row) break;
          await writer.write(new Uint8Array(row.bytes as ArrayBuffer));
        }
        await writer.close();
      };
      pump().catch((err) => console.error("file download failed", err));
      return new Response(readable, {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name as string)}`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=86400, immutable",
        },
      });
    }

    if (request.method === "POST" && !id) {
      if (this.getFlag("locked")) return refuseUpload(request, 403, "This room is locked");
      if (!this.uploads.take()) return json({ error: "Too many uploads, wait a minute" }, 429);
      const tooBig = `File too large (${LIMITS.fileBytes / 1e6} MB max)`;
      const noSpace = `This room is out of file space (${LIMITS.roomFileBytes / 1e6} MB)`;
      const declared = Number(request.headers.get("Content-Length") ?? 0);
      if (declared > LIMITS.fileBytes) return tooLarge(request, tooBig);
      const used = sql.exec("SELECT COALESCE(SUM(size), 0) AS n FROM files").one().n as number;
      const room = LIMITS.roomFileBytes - used;
      if (declared > room) return tooLarge(request, noSpace);
      if (!request.body) return json({ error: "File is empty" }, 400);

      const name = sanitizeFileName(request.headers.get("X-File-Name"));
      const newId = crypto.randomUUID();
      const buf = new Uint8Array(LIMITS.fileChunkBytes);
      let fill = 0, size = 0, idx = 0;
      const put = (bytes: Uint8Array) =>
        sql.exec("INSERT INTO file_chunks (file_id, idx, bytes) VALUES (?, ?, ?)", newId, idx++, bytes);
      const discard = () => sql.exec("DELETE FROM file_chunks WHERE file_id = ?", newId);
      const reader = request.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > LIMITS.fileBytes || size > room) {
            await reader.cancel();
            discard();
            return json({ error: size > LIMITS.fileBytes ? tooBig : noSpace }, 413);
          }
          for (let at = 0; at < value.byteLength; ) {
            const n = Math.min(buf.byteLength - fill, value.byteLength - at);
            buf.set(value.subarray(at, at + n), fill);
            fill += n;
            at += n;
            if (fill === buf.byteLength) {
              put(buf.slice());
              fill = 0;
            }
          }
        }
        if (fill > 0) put(buf.slice(0, fill));
      } catch (err) {
        discard();
        console.error("file upload failed", err);
        return json({ error: "Upload interrupted, try again" }, 400);
      }
      if (size === 0) return json({ error: "File is empty" }, 400);

      const addedAt = Date.now();
      const meta = { id: newId, name, size, addedAt };
      sql.exec("INSERT INTO files (id, name, size, created_at) VALUES (?, ?, ?, ?)", newId, name, size, addedAt);
      this.document.transact(() => this.document.getArray("files").push([meta]), SERVER_UPLOAD_ORIGIN);
      await this.persistSnapshot();
      this.reportSoon();
      return json(meta, 201);
    }

    if (request.method === "DELETE" && id) {
      if (this.getFlag("locked")) return json({ error: "This room is locked" }, 403);
      const deleted = sql.exec("DELETE FROM files WHERE id = ?", id).rowsWritten;
      sql.exec("DELETE FROM file_chunks WHERE file_id = ?", id);
      if (!deleted) return json({ error: "not found" }, 404);
      removeUploadFromArray(this.document, "files", id);
      await this.persistSnapshot();
      this.reportSoon();
      return json({ ok: true }, 200);
    }

    return json({ error: "method not allowed" }, 405);
  }
}
