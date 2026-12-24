import { normalizeRoomName } from "../shared/limits";

export const json = (body: unknown, status: number) => Response.json(body, { status });

/** Read and discard the request body before replying so clients see the HTTP error cleanly. */
export async function refuseUpload(request: Request, status: number, error: string) {
  await request.body?.pipeTo(new WritableStream()).catch(() => {});
  return json({ error }, status);
}

export const tooLarge = (request: Request, error: string) => refuseUpload(request, 413, error);

export function sanitizeFileName(header: string | null): string {
  let raw = "";
  try {
    raw = decodeURIComponent(header ?? "");
  } catch {
    raw = header ?? "";
  }
  // eslint-disable-next-line no-control-regex
  const name = raw.replace(/[/\\\x00-\x1f\x7f"']/g, "").trim().slice(0, 120);
  return name || "file";
}

export function roomFromPath(segment: string): string | null {
  try {
    return normalizeRoomName(decodeURIComponent(segment));
  } catch {
    return null; // malformed percent-encoding
  }
}

/** Workers AI streams Server-Sent Events. Pass on only the answer text (no reasoning, no framing). */
export function sseToText() {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  const handle = (line: string, out: TransformStreamDefaultController<Uint8Array>) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return;
    try {
      const msg = JSON.parse(data);
      const text: unknown = msg.response ?? msg.choices?.[0]?.delta?.content;
      if (typeof text === "string" && text) out.enqueue(encoder.encode(text));
    } catch {
      // partial or non-JSON line: skip
    }
  };
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, out) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) handle(line, out);
    },
    flush(out) {
      handle(buffer, out);
    },
  });
}
