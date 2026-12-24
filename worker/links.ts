import { normalizeSlug } from "../shared/links";

const LINK_NOT_FOUND = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Link not found</title><style>
:root{color-scheme:light dark;--bg:#fff;--fg:#1a1a1a;--muted:#666;--accent:#2563eb}
@media (prefers-color-scheme:dark){:root{--bg:#16181d;--fg:#e8e8e8;--muted:#9aa0a6;--accent:#7aa2ff}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif;padding:16px;box-sizing:border-box}
main{max-width:420px;text-align:center}h1{font-size:22px;margin:0 0 8px}p{color:var(--muted);margin:0 0 16px}a{color:var(--accent)}
</style></head><body><main><h1>Link not found</h1><p>{name} doesn't exist or has expired. Check the spelling, or ask your teacher for a new link.</p>
<a href="/">Go to harveycodes.com</a></main></body></html>`;

/** harveycodes.com/go/<name>: redirect with 302 and no-store so edits take effect immediately. */
export async function openShortLink(env: Env, path: string) {
  let raw = "";
  try {
    raw = decodeURIComponent(path.slice(4));
  } catch {
    // malformed: treated as not found
  }
  const slug = normalizeSlug(raw.replace(/\/+$/, ""));
  const url = slug ? await env.Directory.getByName("main").openLink(slug) : null;
  if (url) {
    return new Response(null, {
      status: 302,
      headers: { Location: url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  }
  const name = slug ? `/go/${slug}` : "This link";
  return new Response(LINK_NOT_FOUND.replace("{name}", name), {
    status: 404,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
