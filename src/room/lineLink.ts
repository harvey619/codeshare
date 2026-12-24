// Shareable line links: #L10, #L10-20, or #app.py:L10-20

export type LineTarget = { file?: string; start: number; end: number };

export function parseLineHash(hash: string): LineTarget | null {
  const raw = hash.replace(/^#/, "");
  if (!raw) return null;
  const match = raw.match(/^(?:([^:]+):)?L(\d+)(?:-L?(\d+))?$/i);
  if (!match) return null;
  const start = Number(match[2]);
  const end = match[3] ? Number(match[3]) : start;
  if (!Number.isSafeInteger(start) || start < 1 || !Number.isSafeInteger(end) || end < 1) return null;
  let file: string | undefined;
  if (match[1]) {
    try {
      file = decodeURIComponent(match[1]);
    } catch {
      file = match[1];
    }
  }
  return { file, start: Math.min(start, end), end: Math.max(start, end) };
}

export function formatLineHash(file: string | undefined, start: number, end: number): string {
  const a = Math.max(1, Math.min(start, end));
  const b = Math.max(1, Math.max(start, end));
  const range = a === b ? `L${a}` : `L${a}-${b}`;
  return file ? `#${encodeURIComponent(file)}:${range}` : `#${range}`;
}
