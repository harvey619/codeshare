import { describe, it, expect } from "vitest";
import { base64ToBytes, bytesToBase64, cleanProjectFileName, exportProjectZip, isTextFile } from "./pyProject";

describe("pyProject helpers", () => {
  it("classifies text vs binary files", () => {
    expect(isTextFile({ name: "main.py" })).toBe(true);
    expect(isTextFile({ name: "levels.json" })).toBe(true);
    expect(isTextFile({ name: "hero.png", type: "image/png" })).toBe(false);
    expect(isTextFile({ name: "jump.wav", type: "audio/wav" })).toBe(false);
  });

  it("sanitizes filenames while preserving safe subfolders", () => {
    expect(cleanProjectFileName("sprites/hero.png")).toBe("sprites/hero.png");
    expect(cleanProjectFileName("../../evil.py")).toBe("evil.py");
    expect(cleanProjectFileName("   ")).toBeNull();
  });

  it("round-trips base64 bytes and builds a zip with text and binary entries", () => {
    const raw = new Uint8Array([0, 1, 2, 127, 128, 255]);
    expect([...base64ToBytes(bytesToBase64(raw))]).toEqual([...raw]);
    const zip = exportProjectZip(
      [{ name: "main.py", content: "print(1)\n" }],
      [{ name: "sprite.bin", mime: "application/octet-stream", bytes: raw }],
    );
    expect(new DataView(zip.buffer).getUint32(0, true)).toBe(0x04034b50);
    const text = new TextDecoder().decode(zip);
    expect(text).toContain("main.py");
    expect(text).toContain("sprite.bin");
  });
});
