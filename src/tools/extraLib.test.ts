import { describe, it, expect } from "vitest";
import { formatInBase, parseDelimited, parseInBase, rowsToJson, rowsToMarkdown, twosComplement } from "./extraLib";

describe("Binary Lab helpers", () => {
  it("parses and formats binary, octal, decimal and hex", () => {
    expect(parseInBase("0b101010", 2)).toBe(42n);
    expect(parseInBase("2a", 16)).toBe(42n);
    expect(parseInBase("52", 8)).toBe(42n);
    expect(parseInBase("-42", 10)).toBe(-42n);
    expect(parseInBase("xyz", 10)).toBeNull();
    expect(formatInBase(255n, 16)).toBe("FF");
    expect(formatInBase(42n, 2)).toBe("101010");
  });

  it("computes 8-bit and 16-bit two's complement", () => {
    expect(twosComplement(127, 8)).toBe(127);
    expect(twosComplement(128, 8)).toBe(-128);
    expect(twosComplement(255, 8)).toBe(-1);
    expect(twosComplement(65535, 16)).toBe(-1);
  });
});

describe("CSV / TSV parser", () => {
  it("parses quoted commas, doubled quotes and TSV", () => {
    expect(parseDelimited('name,note\nAna,"hello, ""world"""\nBen,ok')).toEqual([
      ["name", "note"],
      ["Ana", 'hello, "world"'],
      ["Ben", "ok"],
    ]);
    expect(parseDelimited("a\tb\n1\t2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("converts rows to JSON and Markdown tables", () => {
    const headers = ["name", "score"];
    const rows = [["Ana", "95"], ["Ben", "80"]];
    expect(rowsToJson(headers, rows)).toEqual([
      { name: "Ana", score: "95" },
      { name: "Ben", score: "80" },
    ]);
    expect(rowsToMarkdown(headers, rows)).toBe("| name | score |\n| --- | --- |\n| Ana | 95 |\n| Ben | 80 |");
  });
});
