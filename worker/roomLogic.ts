// Pure room document and storage helpers, separated from the Durable Object so they can be
// unit-tested directly with Vitest.
import type * as Y from "yjs";
import { MAIN_ID, dedupeTabs, textKey, type FileTab } from "../shared/files";
import { LIMITS } from "../shared/limits";

export const SERVER_UPLOAD_ORIGIN = "server-upload";

/** Strip entries from Y.Array("images"|"files") whose id is missing from SQLite or duplicated. */
export function reconcileUploadArray(doc: Y.Doc, kind: "images" | "files", validIds: ReadonlySet<string>): number {
  const arr = doc.getArray<{ id?: unknown }>(kind);
  const items = arr.toArray();
  const seen = new Set<string>();
  const drop: number[] = [];
  items.forEach((item, i) => {
    const id = typeof item?.id === "string" ? item.id : null;
    if (!id || !validIds.has(id) || seen.has(id)) drop.push(i);
    else seen.add(id);
  });
  if (drop.length > 0) {
    doc.transact(() => {
      for (let i = drop.length - 1; i >= 0; i--) arr.delete(drop[i], 1);
    }, SERVER_UPLOAD_ORIGIN);
  }
  return drop.length;
}

/** Remove all entries matching `id` from Y.Array("images"|"files"). */
export function removeUploadFromArray(doc: Y.Doc, kind: "images" | "files", id: string): boolean {
  const arr = doc.getArray<{ id?: unknown }>(kind);
  const items = arr.toArray();
  let removed = false;
  doc.transact(() => {
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i]?.id === id) {
        arr.delete(i, 1);
        removed = true;
      }
    }
  }, SERVER_UPLOAD_ORIGIN);
  return removed;
}

/** True when every file text in the room is blank (only whitespace). */
export function isDocBlank(doc: Y.Doc): boolean {
  return [...doc.share.keys()]
    .filter((key) => key === "code" || key.startsWith("file:"))
    .every((key) => doc.getText(key).toString().trim() === "");
}

/** Clear all code, tabs, uploads and metadata in the in-memory Y.Doc. */
export function wipeDoc(doc: Y.Doc) {
  doc.transact(() => {
    for (const key of [...doc.share.keys()]) {
      if (key === "code" || key.startsWith("file:")) {
        const text = doc.getText(key);
        text.delete(0, text.length);
      }
    }
    for (const key of ["images", "files", "tabs"]) {
      const arr = doc.getArray(key);
      arr.delete(0, arr.length);
    }
    const meta = doc.getMap("meta");
    for (const key of [...meta.keys()]) meta.delete(key);
  });
}

/** File names and character counts for the history list. */
export function summarizeDoc(doc: Y.Doc): { name: string; chars: number }[] {
  let tabs = dedupeTabs(doc.getArray<FileTab>("tabs").toArray());
  if (tabs.length === 0) tabs = [{ id: MAIN_ID, name: "main" }];
  return tabs.map((t) => ({ name: t.name, chars: doc.getText(textKey(t.id)).length }));
}

export function parseImageDim(header: string | null): number {
  const n = Number(header);
  return Number.isSafeInteger(n) && n > 0 && n <= 20000 ? n : 0;
}

/** Decide whether an upload fits the site-wide cap and the network's daily allowance. */
export function checkUploadQuota(
  siteTotalBytes: number,
  networkDayBytes: number,
  uploadBytes: number,
  hasNetworkKey: boolean,
): { error: string; status: number } | null {
  if (siteTotalBytes + uploadBytes > LIMITS.siteStorageBytes) {
    return { error: "The site is out of storage space right now. Ask your teacher to clear old rooms.", status: 507 };
  }
  if (hasNetworkKey && networkDayBytes + uploadBytes > LIMITS.uploadBytesPerDay) {
    return { error: `Today's upload limit (${LIMITS.uploadBytesPerDay / 1e9} GB per network) is used up. Try again tomorrow.`, status: 429 };
  }
  return null;
}
