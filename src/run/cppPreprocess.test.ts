import { describe, expect, it } from "vitest";
import JSCPP from "JSCPP";
import { findUnsupportedHeaders, inlineLocalIncludes } from "./cppPreprocess";
import { CPP_EXAMPLES } from "../tools/cppExamples";

describe("cppPreprocess & starter examples", () => {
  it("inlines local header files and prevents circular loops", () => {
    const out = inlineLocalIncludes('#include "a.h"\nint main(){return f();}', [
      { name: "a.h", text: '#include "a.h"\nint f(){return 7;}' },
    ]);
    expect(out).toContain("int f(){return 7;}");
    expect(out).not.toContain('#include "a.h"');
  });

  it("detects unsupported STL headers cleanly", () => {
    expect(findUnsupportedHeaders("#include <iostream>\n#include <vector>\n#include <map>")).toEqual(["vector", "map"]);
  });

  it("runs every starter C++ example cleanly in JSCPP", () => {
    for (const ex of CPP_EXAMPLES) {
      let stdout = "";
      const [main, ...rest] = ex.files;
      const expanded = inlineLocalIncludes(
        main.content,
        rest.map((f) => ({ name: f.name, text: f.content })),
      );
      const code = JSCPP.run(expanded, ex.stdin, {
        stdio: { write: (s) => { stdout += s; } },
        maxTimeout: 5000,
      });
      expect(code, `example ${ex.id} exited non-zero`).toBe(0);
      expect(stdout.trim().length, `example ${ex.id} produced empty output`).toBeGreaterThan(0);
    }
  });
});
