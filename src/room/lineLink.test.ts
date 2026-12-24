import { describe, it, expect } from "vitest";
import { formatLineHash, parseLineHash } from "./lineLink";

describe("lineLink", () => {
  it("parses single line, range, and file-scoped hashes", () => {
    expect(parseLineHash("#L10")).toEqual({ file: undefined, start: 10, end: 10 });
    expect(parseLineHash("#L10-20")).toEqual({ file: undefined, start: 10, end: 20 });
    expect(parseLineHash("#L25-L12")).toEqual({ file: undefined, start: 12, end: 25 });
    expect(parseLineHash("#app.py:L5-8")).toEqual({ file: "app.py", start: 5, end: 8 });
  });

  it("rejects empty or invalid hashes", () => {
    expect(parseLineHash("")).toBeNull();
    expect(parseLineHash("#L0")).toBeNull();
    expect(parseLineHash("#intro")).toBeNull();
  });

  it("formats hashes cleanly", () => {
    expect(formatLineHash(undefined, 7, 7)).toBe("#L7");
    expect(formatLineHash(undefined, 7, 12)).toBe("#L7-12");
    expect(formatLineHash("app.py", 3, 9)).toBe("#app.py:L3-9");
  });
});
