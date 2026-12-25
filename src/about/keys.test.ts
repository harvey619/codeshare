import { describe, expect, it } from "vitest";
import { layout, race, splice } from "./keys";

const word = (keys: { ch: string }[]) => keys.map((k) => k.ch).join("");

describe("layout", () => {
  it("puts each word that doesn't fit on its own row", () => {
    const text = "let's code together";
    const cells = layout(text);
    expect(cells).toHaveLength(text.length + 1);
    expect(cells[0]).toEqual({ col: 0, row: 0 });
    expect(cells[text.indexOf("code")]).toEqual({ col: 0, row: 1 });
    expect(cells[text.indexOf("together")]).toEqual({ col: 0, row: 2 });
  });

  it("breaks a word longer than a row", () => {
    expect(layout("abcdefghij")[8]).toEqual({ col: 0, row: 1 });
  });
});

describe("splice", () => {
  it("finds inserts, deletes and replacements", () => {
    expect(splice("code", "coder")).toEqual({ index: 4, remove: 0, insert: "r" });
    expect(splice("code", "decode", 2)).toEqual({ index: 0, remove: 0, insert: "de" });
    expect(splice("coder", "code")).toEqual({ index: 4, remove: 1, insert: "" });
    expect(splice("code", "cXe", 2)).toEqual({ index: 1, remove: 2, insert: "X" });
  });

  it("uses the caret to place a repeated letter", () => {
    expect(splice("aa", "aaa", 1)).toEqual({ index: 0, remove: 0, insert: "a" });
  });
});

describe("race", () => {
  it("last write wins leaves the two screens different", () => {
    const { typed, synced } = race("lww");
    expect(typed.map(word)).toEqual(["coder", "decode"]);
    expect(synced.map(word)).toEqual(["decode", "coder"]);
  });

  it("Yjs keeps both edits, and the original characters keep their ids", () => {
    const { start, synced } = race("yjs");
    expect(synced.map(word)).toEqual(["decoder", "decoder"]);
    const ids = synced[0].map((k) => k.id);
    expect(synced[1].map((k) => k.id)).toEqual(ids);
    for (const k of start[0]) expect(ids).toContain(k.id);
  });
});
