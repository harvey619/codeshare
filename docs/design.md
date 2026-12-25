# codeshare — design

Share-a-link code pad with live multi-user editing and classroom tools (`harveycodes.com`).
Open `/anything` and you're in a room that anyone else at the same URL can edit with you.

## Goals

- Live editing for small coding classes (typically 5–30 people), responsive across desktop, laptop, and phone
- Zero accounts, zero passwords: the URL is the room (plus encrypted view-only links and token-protected `/admin`)
- Runs entirely on Cloudflare's **free plan**, with no payment card on file
- Teaches: realtime sync (last-write-wins vs CRDTs), WebSockets and presence, the Clipboard API, chunked binary storage, sandboxed execution, and abuse controls

## Stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | Vite 8 + React 19 + TypeScript 7 | Tool behind a link: no SEO, no server rendering needed |
| Editor | CodeMirror 6 + `y-codemirror.next` | Lightweight, first-class Yjs binding, dynamic syntax highlighting and theme compartments |
| Sync | Yjs (CRDT) | Concurrent edits merge without conflicts; awareness protocol gives presence, cursors, raised hands, and Follow/Presenting |
| Realtime server | Cloudflare Worker + one Durable Object per room (`y-partyserver`) | Each room is a single stateful object holding live WebSockets; free plan supports SQLite-backed DOs |
| Storage | Room Durable Object SQLite + singleton `Directory` DO | Doc snapshot, history, images, and chunked files live with the room and die with it. No R2, no card |
| Hosting | Cloudflare Workers (static assets + Worker in one deploy) | Same free plan, one `wrangler deploy`, Workers Logs enabled |
| Look | `minimalist-ui` | Clean light/dark theme, zero CSS framework bloat |

## Architecture

```
Browser (Vite + React + CodeMirror 6)
  │
  ├─ GET /, /:room, /view/:tok, /tools, /about, /admin ─► Worker static assets (SPA + public/_headers)
  │
  ├─ GET /go/:slug ──────────────────────────────► Worker ──► Directory DO (302 redirect + click count)
  │
  ├─ WebSocket /parties/room/:room ──────────────► Worker (per-IP rate limit) ──► Room DO
  ├─ WebSocket /parties/view/:token ─────────────► Worker (decrypt AES-GCM)   ──► Room DO (read-only)
  │                                                   • Yjs doc in memory + SQLite snapshot (debounced)
  │                                                   • history checkpoints (every 5 min, last 30)
  │                                                   • images & chunked files (server writes Y.Doc meta)
  │                                                   • room_flags: pinned (no expiry), locked (read-only)
  │                                                   • alarm: 14 days after last edit → wipe()
  │
  ├─ POST/GET/DELETE /api/rooms/:room/(images|files) ► Worker (rate limit + Directory quota) ──► Room DO
  ├─ POST /api/rooms/:room/explain ──────────────────► Worker (rate limit) ──► Room DO (Workers AI)
  └─ /api/admin/* ───────────────────────────────────► Worker (Bearer ADMIN_TOKEN) ──► Directory / Room DO
```

### Routing

- `/` → opens the shared classroom room `/now` (default file `notes.md`)
- `/:room` → open (or create) that room (`^[a-z0-9-]{1,40}$`, reserved prefixes: `tools`, `view`, `admin`, `go`; reserved exact name: `about`)
- `/view/:token` → AES-GCM encrypted room token; browser never learns the editable room name
- `/tools`, `/tools/:slug` → 21 lazy-loaded in-browser tools
- `/about` → lazy-loaded page for clients and visitors; opens no room connection. "Try it" opens a new random room, never `/now`
- `/admin` → teacher dashboard (rooms, pin/lock/end/delete, clear empty, short links)
- `/go/:slug` → managed short links

### Room lifecycle

1. First connection to `/parties/room/:room` creates or wakes the DO by name
2. `onLoad()` creates SQLite tables, cleans interrupted file chunks, loads the snapshot, reconciles `images`/`files` arrays against SQLite, and mirrors `locked` to `meta`
3. Edits are relayed live; `onSave()` writes a debounced snapshot and history checkpoint, and schedules the expiry alarm for `now + 14 days` (unless pinned)
4. Alarm fires (or admin clicks Delete) → `wipe()` closes sockets, clears SQLite and in-memory Y.Doc, and removes the room from `Directory`

## Data model (Y.Doc)

- `Y.Array("tabs")`: `{ id, name }[]` (up to 10 files)
- `Y.Text("code")`: first file (`main`), plus `Y.Text("file:<id>")` for extra files
- `Y.Array("images")`, `Y.Array("files")`: server-written upload metadata (client tampering is pruned against SQLite)
- `Y.Map("meta")`: `{ language?, locked?, handsClearedAt? }` (`locked` is server-authoritative)
- Awareness: `{ user: { name, color, colorLight }, hand, presenting, view: { tab, line }, following }`

## Limits and abuse controls

All limits live in `shared/limits.ts` and are enforced server-side:

| Limit | Value | Where |
|---|---|---|
| Doc size (soft / hard) | 200k chars / 1 MB encoded | Client change filter / Room DO `onSave()` |
| WebSocket message size & rate | 256 KB · 30/s (burst 60) | Room DO `onMessage()` |
| Connections per room | 50 | Room DO `onConnect()` |
| Images | ≤1.5 MB each, 20 per room (PNG/JPEG/WebP/GIF) | Client compress + Room DO magic-byte sniff |
| Files | ≤100 MB each (1.5 MB SQLite chunks), 300 MB per room | Worker + Room DO streaming upload |
| Per-room uploads / explains | 10 uploads/min · 5 burst + 1/min explains (active room only) | Room DO |
| Per-network rates (across all rooms) | 30 uploads/min · 15 explains/min · 150 sockets/min · 1 GB uploads/day | Worker `ratelimits` + `Directory` |
| Site-wide storage cap | 4 GB (below 5 GB free plan limit) | `Directory.reserveUpload()` |
| Room lifetime | 14 days after last edit (unless pinned) | Room DO alarm |

Content safety: images are served with sniffed MIME types (`X-Content-Type-Options: nosniff`, SVG refused); files are served as `application/octet-stream` attachments; student code runs in sandboxed `srcdoc` iframes (`allow-scripts` only, opaque origin) with `event.source` validation; `public/_headers` sets `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`.

## Testing & CI

- **Unit (Vitest):** room names, token bucket, short links, image magic bytes, view tokens, per-network guard, pure room/quota logic, ZIP builder, line links, tools logic.
- **E2E (Playwright):** multi-browser CRDT sync, image paste & delete, chunked file upload & delete, history restore & retry, view-only links, mobile layout, line links, zip export, Follow me & Clear hands, admin dashboard (pin, lock, end, delete, clear empty, short links), Python/Turtle playground, and all 16 tools.
- **CI (`.github/workflows/ci.yml`):** runs `oxlint`, `tsc -b`, `vitest run`, and Playwright on every push to `main` and pull request.
