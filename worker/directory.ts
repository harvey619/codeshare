import { DurableObject } from "cloudflare:workers";
import { isLive, type ShortLink } from "../shared/links";
import { checkUploadQuota } from "./roomLogic";

const toLink = (r: Record<string, SqlStorageValue>): ShortLink => ({
  slug: r.slug as string,
  url: r.url as string,
  note: r.note as string,
  expires: r.expires as number | null,
  created: r.created as number,
  clicks: r.clicks as number,
  lastClick: r.last_click as number | null,
});

// One small Durable Object that every room reports to, so the admin page can list rooms.
// Rooms report when they're edited, when someone joins or leaves, and when they're wiped.

export type RoomReport = {
  size: number; // bytes in the room's own SQLite (doc, history, images, files)
  people: number;
  images: number;
  files: number;
  lastEdit: number | null;
  expires: number | null;
  pinned?: boolean;
  locked?: boolean;
};
export type RoomRow = RoomReport & { name: string; updated: number; pinned: boolean; locked: boolean };
export type WorkspaceReport = { files: number; assets: number; size: number; updated: number };
export type WorkspaceRow = WorkspaceReport & { name: string };

export class Directory extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS rooms (
      name TEXT PRIMARY KEY, size INTEGER, people INTEGER, images INTEGER, files INTEGER,
      last_edit INTEGER, expires INTEGER, updated INTEGER,
      pinned INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0)`);
    // Upgrade existing SQLite databases created before pinned/locked existed.
    for (const col of ["pinned", "locked"]) {
      try {
        ctx.storage.sql.exec(`ALTER TABLE rooms ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 0`);
      } catch {
        // column already exists
      }
    }
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS links (
      slug TEXT PRIMARY KEY, url TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', expires INTEGER,
      created INTEGER NOT NULL, clicks INTEGER NOT NULL DEFAULT 0, last_click INTEGER)`);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS upload_usage (
      day TEXT NOT NULL, who TEXT NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY (day, who))`);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS workspaces (
      name TEXT PRIMARY KEY, files INTEGER NOT NULL, assets INTEGER NOT NULL, size INTEGER NOT NULL, updated INTEGER NOT NULL)`);
  }

  // ---- Upload allowance ----

  /**
   * Check an upload against the site-wide storage cap and the sender's daily allowance, and
   * count it if allowed. `who` is a hashed network (null in local dev: no daily allowance).
   */
  reserveUpload(who: string | null, bytes: number): { error: string; status: number } | null {
    const sql = this.ctx.storage.sql;
    const roomBytes = sql.exec("SELECT COALESCE(SUM(size), 0) AS n FROM rooms").one().n as number;
    const wsBytes = sql.exec("SELECT COALESCE(SUM(size), 0) AS n FROM workspaces").one().n as number;
    const total = roomBytes + wsBytes;
    const day = new Date().toISOString().slice(0, 10);
    if (who !== null) sql.exec("DELETE FROM upload_usage WHERE day <> ?", day);
    const row = who === null ? null : sql.exec("SELECT bytes FROM upload_usage WHERE day = ? AND who = ?", day, who).toArray()[0];
    const used = (row?.bytes as number | undefined) ?? 0;
    const refused = checkUploadQuota(total, used, bytes, who !== null);
    if (refused) return refused;
    if (who !== null) {
      sql.exec(
        "INSERT INTO upload_usage (day, who, bytes) VALUES (?, ?, ?) ON CONFLICT (day, who) DO UPDATE SET bytes = bytes + excluded.bytes",
        day, who, bytes,
      );
    }
    return null;
  }

  // ---- Short links (/go/<slug>) ----

  listLinks(): ShortLink[] {
    return this.ctx.storage.sql.exec("SELECT * FROM links ORDER BY created DESC").toArray().map(toLink);
  }

  /** The link to follow, counting the visit; null if there's none or it has expired. */
  openLink(slug: string): string | null {
    const row = this.ctx.storage.sql.exec("SELECT * FROM links WHERE slug = ?", slug).toArray()[0];
    if (!row || !isLive(toLink(row))) return null;
    this.ctx.storage.sql.exec("UPDATE links SET clicks = clicks + 1, last_click = ? WHERE slug = ?", Date.now(), slug);
    return row.url as string;
  }

  /** Add a link, or edit one (`from` is its old name when renaming). Returns an error message on a clash. */
  saveLink(link: { slug: string; url: string; note: string; expires: number | null }, from: string | null): string | null {
    const sql = this.ctx.storage.sql;
    const taken = sql.exec("SELECT 1 FROM links WHERE slug = ?", link.slug).toArray().length > 0;
    if (from === null) {
      if (taken) return `/go/${link.slug} already exists`;
      sql.exec("INSERT INTO links (slug, url, note, expires, created) VALUES (?, ?, ?, ?, ?)", link.slug, link.url, link.note, link.expires, Date.now());
      return null;
    }
    if (from !== link.slug && taken) return `/go/${link.slug} already exists`;
    const changed = sql.exec("UPDATE links SET slug = ?, url = ?, note = ?, expires = ? WHERE slug = ?", link.slug, link.url, link.note, link.expires, from).rowsWritten;
    return changed ? null : `/go/${from} doesn't exist any more`;
  }

  deleteLink(slug: string) {
    this.ctx.storage.sql.exec("DELETE FROM links WHERE slug = ?", slug);
  }

  report(name: string, r: RoomReport) {
    this.ctx.storage.sql.exec(
      `INSERT INTO rooms (name, size, people, images, files, last_edit, expires, updated, pinned, locked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (name) DO UPDATE SET size = excluded.size, people = excluded.people, images = excluded.images,
         files = excluded.files, last_edit = COALESCE(excluded.last_edit, rooms.last_edit), expires = excluded.expires,
         updated = excluded.updated, pinned = excluded.pinned, locked = excluded.locked`,
      name, r.size, r.people, r.images, r.files, r.lastEdit, r.expires, Date.now(), r.pinned ? 1 : 0, r.locked ? 1 : 0,
    );
  }

  remove(name: string) {
    this.ctx.storage.sql.exec("DELETE FROM rooms WHERE name = ?", name);
  }

  list(): RoomRow[] {
    return this.ctx.storage.sql
      .exec("SELECT * FROM rooms ORDER BY pinned DESC, people DESC, COALESCE(last_edit, updated) DESC")
      .toArray()
      .map((r) => ({
        name: r.name as string,
        size: r.size as number,
        people: r.people as number,
        images: r.images as number,
        files: r.files as number,
        lastEdit: r.last_edit as number | null,
        expires: r.expires as number | null,
        updated: r.updated as number,
        pinned: Boolean(r.pinned),
        locked: Boolean(r.locked),
      }));
  }

  // ---- Student Python workspaces ----

  reportWorkspace(name: string, r: WorkspaceReport) {
    this.ctx.storage.sql.exec(
      `INSERT INTO workspaces (name, files, assets, size, updated) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (name) DO UPDATE SET files = excluded.files, assets = excluded.assets, size = excluded.size, updated = excluded.updated`,
      name, r.files, r.assets, r.size, r.updated,
    );
  }

  removeWorkspace(name: string) {
    this.ctx.storage.sql.exec("DELETE FROM workspaces WHERE name = ?", name);
  }

  listWorkspaces(): WorkspaceRow[] {
    return this.ctx.storage.sql
      .exec("SELECT * FROM workspaces ORDER BY updated DESC")
      .toArray()
      .map((r) => ({
        name: r.name as string,
        files: r.files as number,
        assets: r.assets as number,
        size: r.size as number,
        updated: r.updated as number,
      }));
  }
}
