/// <reference lib="webworker" />
import JSCPP from "JSCPP";
import { findUnsupportedHeaders, inlineLocalIncludes } from "./cppPreprocess";
import type { RunFile } from "./runner";

export type CppRequest = {
  code: string;
  stdin: string;
  files: RunFile[];
};

self.onmessage = (e: MessageEvent<CppRequest>) => {
  const { code, stdin, files } = e.data;
  const unsupported = findUnsupportedHeaders(code);
  if (unsupported.length > 0) {
    postMessage({
      type: "out",
      stream: "warn",
      text: `Note: Browser C++ supports <iostream>, <iomanip>, <cmath>, <cstring>, <cctype>, <cstdio>, <cstdlib>, <ctime> (for text use char name[64] instead of std::string). Not built in: ${unsupported.map((h) => `<${h}>`).join(", ")}.`,
    });
  }

  const expanded = inlineLocalIncludes(code, files ?? []);
  let buffer = "";
  const flush = () => {
    if (!buffer) return;
    const lines = buffer.split("\n");
    const trailing = lines.pop() ?? "";
    for (const line of lines) {
      postMessage({ type: "out", stream: "log", text: line });
    }
    buffer = trailing;
  };

  const started = performance.now();
  try {
    const exitCode = JSCPP.run(expanded, stdin ?? "", {
      stdio: {
        write(s: string) {
          buffer += s;
          if (buffer.includes("\n")) flush();
        },
      },
      unsigned_overflow: "warn",
      maxTimeout: 10_000,
    });
    if (buffer) {
      postMessage({ type: "out", stream: "log", text: buffer });
      buffer = "";
    }
    const ms = Math.max(1, Math.round(performance.now() - started));
    if (exitCode !== 0) {
      postMessage({ type: "out", stream: "info", text: `Program exited with code ${exitCode} (${ms}ms)` });
    }
  } catch (err) {
    if (buffer) {
      postMessage({ type: "out", stream: "log", text: buffer });
      buffer = "";
    }
    const msg = err instanceof Error ? err.message : String(err);
    postMessage({ type: "out", stream: "error", text: msg });
  }
  postMessage({ type: "done" });
};
