import { describe, it, expect } from "vitest";
import { buildZip } from "./zip";

describe("buildZip", () => {
  it("writes valid PKZIP local, central and EOCD headers", () => {
    const zip = buildZip([
      { name: "notes.md", content: "# Hello\n" },
      { name: "app.py", content: "print(42)\n" },
    ]);
    const view = new DataView(zip.buffer);
    // Local header signature PK\x03\x04
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // End of central directory signature PK\x05\x06 at the tail
    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(zip.length - 12, true)).toBe(2);
    const text = new TextDecoder().decode(zip);
    expect(text).toContain("notes.md");
    expect(text).toContain("# Hello\n");
    expect(text).toContain("app.py");
    expect(text).toContain("print(42)\n");
  });
});
