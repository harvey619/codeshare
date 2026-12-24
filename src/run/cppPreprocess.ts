import type { RunFile } from "./runner";

const UNSUPPORTED_HEADERS = new Set([
  "string", "vector", "map", "unordered_map", "set", "unordered_set", "algorithm",
  "queue", "stack", "deque", "list", "tuple", "fstream", "sstream", "thread",
]);

/**
 * Inlines local `#include "file.h"` directives from other files in the room/project
 * so students can split C++ helpers across tabs. Prevents circular includes.
 */
export function inlineLocalIncludes(code: string, files: RunFile[], seen = new Set<string>()): string {
  const byName = new Map(files.map((f) => [f.name.toLowerCase(), f.text]));
  return code.replace(/^[ \t]*#include[ \t]+"([^"]+)"[ \t]*$/gm, (line, rawName: string) => {
    const key = rawName.trim().toLowerCase();
    const content = byName.get(key);
    if (content === undefined) return line;
    if (seen.has(key)) return "";
    seen.add(key);
    return inlineLocalIncludes(content, files, seen);
  });
}

/** Checks if code imports STL headers that the lightweight browser C++ interpreter doesn't implement. */
export function findUnsupportedHeaders(code: string): string[] {
  const found: string[] = [];
  const re = /^[ \t]*#include[ \t]*<([^>]+)>/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    const name = m[1].trim();
    if (UNSUPPORTED_HEADERS.has(name) && !found.includes(name)) found.push(name);
  }
  return found;
}
