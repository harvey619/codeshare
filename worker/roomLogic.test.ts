import { describe, it, expect } from "vitest";
import * as Y from "yjs";
import { LIMITS } from "../shared/limits";
import { sanitizeFileName, sseToText } from "./http";
import {
  checkUploadQuota,
  isDocBlank,
  parseImageDim,
  reconcileUploadArray,
  removeUploadFromArray,
  summarizeDoc,
  wipeDoc,
} from "./roomLogic";

describe("reconcileUploadArray", () => {
  it("drops fake, malformed and duplicate entries while keeping valid ones", () => {
    const doc = new Y.Doc();
    doc.getArray("images").push([
      { id: "real-1", name: "a.png" },
      { id: "fake-9", name: "spam.png" },
      { id: "real-1", name: "dup.png" },
      { name: "missing-id" },
      { id: "real-2", name: "b.png" },
    ]);
    const dropped = reconcileUploadArray(doc, "images", new Set(["real-1", "real-2"]));
    expect(dropped).toBe(3);
    expect(doc.getArray<{ id: string }>("images").toArray().map((x) => x.id)).toEqual(["real-1", "real-2"]);
  });

  it("removes a specific entry by id", () => {
    const doc = new Y.Doc();
    doc.getArray("files").push([{ id: "f1", name: "a.zip" }, { id: "f2", name: "b.zip" }]);
    expect(removeUploadFromArray(doc, "files", "f1")).toBe(true);
    expect(removeUploadFromArray(doc, "files", "missing")).toBe(false);
    expect(doc.getArray<{ id: string }>("files").toArray().map((x) => x.id)).toEqual(["f2"]);
  });
});

describe("isDocBlank, wipeDoc and summarizeDoc", () => {
  it("detects blank vs non-blank multi-file rooms and wipes completely", () => {
    const doc = new Y.Doc();
    doc.getArray("tabs").push([{ id: "main", name: "notes.md" }, { id: "t2", name: "app.py" }]);
    doc.getText("code").insert(0, "   \n\t ");
    expect(isDocBlank(doc)).toBe(true);

    doc.getText("file:t2").insert(0, "print(1)");
    expect(isDocBlank(doc)).toBe(false);
    expect(summarizeDoc(doc)).toEqual([
      { name: "notes.md", chars: 6 },
      { name: "app.py", chars: 8 },
    ]);

    doc.getArray("images").push([{ id: "i1" }]);
    doc.getMap("meta").set("language", "Python");
    wipeDoc(doc);
    expect(isDocBlank(doc)).toBe(true);
    expect(doc.getArray("tabs").length).toBe(0);
    expect(doc.getArray("images").length).toBe(0);
    expect(doc.getMap("meta").size).toBe(0);
  });

  it("falls back to main when no tabs exist", () => {
    const doc = new Y.Doc();
    doc.getText("code").insert(0, "abc");
    expect(summarizeDoc(doc)).toEqual([{ name: "main", chars: 3 }]);
  });
});

describe("checkUploadQuota", () => {
  it("allows uploads within both site and daily caps", () => {
    expect(checkUploadQuota(0, 0, 10_000, true)).toBeNull();
    expect(checkUploadQuota(LIMITS.siteStorageBytes - 100, LIMITS.uploadBytesPerDay - 100, 100, true)).toBeNull();
  });

  it("refuses with 507 when site storage cap would be exceeded", () => {
    const res = checkUploadQuota(LIMITS.siteStorageBytes - 50, 0, 100, true);
    expect(res?.status).toBe(507);
  });

  it("refuses with 429 when network daily cap would be exceeded, unless local dev", () => {
    const res = checkUploadQuota(0, LIMITS.uploadBytesPerDay - 50, 100, true);
    expect(res?.status).toBe(429);
    expect(checkUploadQuota(0, LIMITS.uploadBytesPerDay, 100, false)).toBeNull();
  });
});

describe("http helpers", () => {
  it("sanitizes filenames and image dimensions", () => {
    expect(sanitizeFileName(encodeURIComponent("../../evil\"file\n.txt"))).toBe("....evilfile.txt");
    expect(sanitizeFileName("")).toBe("file");
    expect(parseImageDim("1200")).toBe(1200);
    expect(parseImageDim("-5")).toBe(0);
    expect(parseImageDim("999999")).toBe(0);
    expect(parseImageDim("abc")).toBe(0);
  });

  it("extracts text chunks from SSE streams", async () => {
    const enc = new TextEncoder();
    const raw = [
      'data: {"response":"Hello "}\n\n',
      'data: {"choices":[{"delta":{"content":"world"}}]}\n',
      "data: [DONE]\n",
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (const chunk of raw) c.enqueue(enc.encode(chunk));
        c.close();
      },
    }).pipeThrough(sseToText());
    const text = await new Response(stream).text();
    expect(text).toBe("Hello world");
  });
});
