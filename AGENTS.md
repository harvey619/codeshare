# AGENTS.md

Project guide for coding agents working on **codeshare** (`harveycodes.com`).

## Stack & architecture

- **Frontend:** Vite 8 + React 19 + TypeScript 7, CodeMirror 6, Yjs (`y-partyserver/provider`, `y-codemirror.next`), plain CSS in `src/index.css` (minimalist-ui).
- **Backend:** Cloudflare Worker (`worker/index.ts`) with SQLite-backed Durable Objects:
  - `Room` (`worker/room.ts`): one Durable Object per room (`YServer` with hibernation), holding Yjs snapshot, history checkpoints, images, chunked files, and `room_flags` (`pinned`, `locked`).
  - `Directory` (`worker/directory.ts`): singleton Durable Object tracking rooms for `/admin`, `/go/<slug>` short links, and site/network upload quotas.
  - Pure unit-testable room & quota logic lives in `worker/roomLogic.ts` and `worker/guard.ts`.
- **Shared rules & limits:** `shared/limits.ts`, `shared/files.ts`, `shared/links.ts`. Never hard-code limits outside `shared/limits.ts`.
- **Tools:** `src/tools/` — 16 lazy-loaded browser-only classroom & developer tools under `/tools`.

## Hard constraints

- **Cloudflare Workers Free plan only** (no payment card, no R2, no KV, no paid features). Keep DO SQLite storage bounded under the 5 GB free cap.
- **Security boundaries:**
  - `Room` writes upload metadata into `Y.Doc` itself and reconciles `Y.Array("images"|"files")` and `meta.locked` against SQLite so clients cannot forge uploads or unlock rooms.
  - Student code execution (`src/run/`) runs inside sandboxed `srcdoc` iframes (`allow-scripts` only, opaque origin) and validates `event.source`.
  - Admin routes require `Authorization: Bearer <ADMIN_TOKEN>` (constant-time SHA-256 comparison); internal DO admin paths are never publicly routed.

## Commands

```bash
npm run dev        # local Vite + Miniflare dev server (http://localhost:5173)
npm run lint       # oxlint (must finish with 0 warnings, 0 errors)
npx tsc -b         # strict TypeScript check (app + worker + node)
npx vitest run     # unit tests (shared, worker, src)
npm run e2e        # Playwright end-to-end tests
npm run build      # production build
npm run deploy     # build and deploy to Cloudflare
```

## Verification before committing

Run `npm run lint`, `npx tsc -b`, `npx vitest run`, and relevant Playwright specs (or full `npm run e2e` for broad changes). Keep commit messages plain and concise.
