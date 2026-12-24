// Limits per visitor, across every room. A room's own limits can be dodged by opening a new
// room name, so uploads, Explain and new connections are also limited here, by network.

type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

/**
 * Who is asking, from Cloudflare's `cf-connecting-ip`. IPv6 is grouped by its /64, since one
 * home or school usually gets a whole /64. Null when there's no client IP (local dev).
 */
export function clientKey(ip: string | null): string | null {
  if (!ip) return null;
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
  return groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** True if this visitor may go ahead. Always true without a client IP (local dev and tests). */
export async function allow(limiter: Limiter | undefined, key: string | null): Promise<boolean> {
  if (!limiter || key === null) return true;
  return (await limiter.limit({ key })).success;
}

/** A short, stable stand-in for the visitor, so raw IP addresses are never stored. */
export async function hashKey(key: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`codeshare:${key}`)));
  return [...digest.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
