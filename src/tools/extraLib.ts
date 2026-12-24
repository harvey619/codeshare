// Pure parsers/formatters for Binary Lab and CSV Viewer (unit-testable, zero DOM).

export function parseInBase(text: string, radix: 2 | 8 | 10 | 16): bigint | null {
  const raw = text.trim().replace(/[_\s]/g, "");
  if (!raw) return null;
  const neg = raw.startsWith("-");
  const body = (neg ? raw.slice(1) : raw).replace(/^0[box]/i, "");
  if (!body) return null;
  const valid =
    radix === 2 ? /^[01]+$/ : radix === 8 ? /^[0-7]+$/ : radix === 10 ? /^\d+$/ : /^[0-9a-f]+$/i;
  if (!valid.test(body)) return null;
  try {
    const prefix = radix === 2 ? "0b" : radix === 8 ? "0o" : radix === 16 ? "0x" : "";
    const n = BigInt(prefix + body);
    return neg ? -n : n;
  } catch {
    return null;
  }
}

export function formatInBase(n: bigint, radix: 2 | 8 | 10 | 16): string {
  const neg = n < 0n;
  const s = (neg ? -n : n).toString(radix).toUpperCase();
  return neg ? `-${s}` : s;
}

export function twosComplement(unsigned: number, bits: 8 | 16): number {
  const mask = (1 << bits) - 1;
  const u = unsigned & mask;
  const sign = 1 << (bits - 1);
  return u & sign ? u - (1 << bits) : u;
}

/** Parse CSV or TSV (handles quoted fields and doubled quotes). */
export function parseDelimited(input: string, delimiter?: "," | "\t" | ";"): string[][] {
  const text = input.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trimEnd();
  if (!text) return [];
  const sep = delimiter ?? (text.split("\n")[0].includes("\t") ? "\t" : ",");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

export function rowsToMarkdown(headers: string[], rows: string[][]): string {
  const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const head = `| ${headers.map(esc).join(" | ")} |`;
  const sep = `| ${headers.map(() => "---").join(" | ")} |`;
  const body = rows.map((r) => `| ${headers.map((_, i) => esc(r[i] ?? "")).join(" | ")} |`);
  return [head, sep, ...body].join("\n");
}

export function rowsToJson(headers: string[], rows: string[][]): Record<string, string>[] {
  return rows.map((r) => Object.fromEntries(headers.map((h, i) => [h || `col${i + 1}`, r[i] ?? ""])));
}
