# codeshare

Share a link, code together live. Open any URL like `/my-room` and you're in a room anyone with the link can edit.

**Live:** https://harveycodes.com

Built for small coding classes: live editing with named cursors, syntax highlighting, images and files shared in a sidebar, teacher controls, and rooms that delete themselves 2 weeks after the last edit. No accounts.

## How it works

- **Frontend:** Vite + React + TypeScript, CodeMirror 6
- **Sync:** Yjs (a CRDT) over WebSockets, via `y-partyserver`
- **Backend:** one Cloudflare Durable Object per room (`worker/room.ts`). It holds the live connections, and stores the document, history, images and chunked files in its own SQLite. It hibernates when idle and deletes itself with an alarm 2 weeks after the last edit (unless pinned)
- **Directory:** a single `Directory` Durable Object (`worker/directory.ts`) tracks rooms for `/admin`, short links (`/go/<slug>`), and site-wide upload caps
- **Cost:** runs entirely on the Cloudflare Workers free plan
- **Tests & CI:** Vitest (unit), Playwright (two-browser sync, upload, admin and tool tests), and GitHub Actions (`.github/workflows/ci.yml`)

## Why a CRDT (LWW vs Yjs)

My first version sent the whole document on every keystroke, and the last write won. When two people typed at once, their messages crossed, each screen overwrote the other's keystroke, and they ended up with different text. A CRDT sends small operations anchored to stable character IDs instead, so edits merge in any order and everyone converges. The same Playwright test fails on the first version and passes on the second. Details in [docs/notes/lww.md](docs/notes/lww.md).

## In a room

- **Several files** per room as tabs (up to 10). The language follows the file extension. Download a single file or **Save .zip** for all tabs.
- **Run**: JavaScript and Python (Pyodide) run in a sandboxed frame in the browser, with a Stop button and an input box for `input()` / `prompt()`. HTML files open a live preview that pulls in the room's CSS and JS files.
- **History**: the room saves a copy every 5 minutes (last 30). Anyone can preview and restore one (after backing up the current state).
- **Share & View-only links**: copy an edit link or an encrypted view-only link (`/view/<token>`) that lets people watch live without being able to edit or learn the room name.
- **Line links**: click **Link line** to copy a direct URL to the current file and line or selection (`#app.py:L10-20`).
- **Classroom controls**: click a name to **Follow** their file and scroll position, toggle **Follow me** to show a one-click Follow banner to everyone else, **Raise hand** (✋), and **Clear hands** for the whole room.
- **Images & files**: paste, drop or upload images and files in the sidebar, and remove them anytime (server-managed metadata prevents forged entries).
- **Explain**: an AI explanation of the selection or file, with a box to ask questions about it (Workers AI, rate-limited per room and per network, active rooms only).
- **Python `input()`** pauses the program and you type the answer in the output, like a terminal (Chrome/Edge; other browsers use an answers box filled in before Run).
- **Python `turtle`** works like desktop Python: `import turtle` draws on a canvas under the code, animated at the usual speeds (`src/run/turtle.py`). Keys, clicks, drags and timers work too (`onkey`, `onclick`, `ondrag`, `ontimer`), including `while True: screen.update()` game loops (Chrome/Edge).
- **harveycodes.com** opens the shared room `/now`. New rooms start with `notes.md`; Preview shows Markdown formatted.

## About page

[harveycodes.com/about](https://harveycodes.com/about) explains the app to people who aren't in a class. It opens no room, and is lazy-loaded so rooms never download it. The keycaps are real Yjs documents running in the page: each key's colour comes from the ID of whoever typed it. Only a room named exactly `about` is reserved, so `/about-me` is still a room.

## Admin

`/admin` lists rooms (people online, size, files, last edit, expiry) with total storage and short links (`/go/<name>`), and lets the teacher:
- **Pin / Unpin** a room so it never expires and is protected from Clear empty rooms
- **Lock / Unlock** a room live (server-enforced read-only for all students)
- **End** a session (disconnects everyone, keeps the content)
- **Delete** a room or **Clear empty rooms**

Protected by `ADMIN_TOKEN`: `npx wrangler secret put ADMIN_TOKEN`. View-only links use `VIEW_KEY`: `npx wrangler secret put VIEW_KEY`. See [`.dev.vars.example`](.dev.vars.example) for local dev setup.

## Tools

[harveycodes.com/tools](https://harveycodes.com/tools) has 21 small tools with search (`/` or `⌘K`), categories and favourites (remembered in the browser, no accounts). Every tool runs entirely in the browser and is its own lazy-loaded chunk, so code rooms never download them.

| Group | Tools |
|---|---|
| Teach | Whiteboard ([Excalidraw](https://github.com/excalidraw/excalidraw), MIT — PNG/SVG/fullscreen), Python playground (Pyodide — `turtle`, `pygame`, multi-file tabs, image/sound assets, username + PIN cloud save, `.zip` export, open in room), Web playground (HTML / CSS / JS live studio with device frames, console, templates, `.zip` & open in room), C++ playground (JSCPP, `cin`/`cout`, multi-file, cloud save), class picker & timer/stopwatch, QR code (links & Wi-Fi, fullscreen) |
| Code | JSON formatter & tree, diff checker (unified/split), regex tester & replace, encode & decode (Base64 / URL / HTML / Hex / Binary / JWT), IDs, passwords/passphrases & file checksums, timestamp & world clock, Markdown to PDF, Binary & number bases, Flexbox & Grid playground |
| Image | Compressor & converter (`.zip` export & target KB), resize & crop (rotate/flip, 4-corner handles), background remover ([BiRefNet_lite](https://github.com/ZhengPeng7/BiRefNet), MIT, [512×512 export](https://huggingface.co/studioludens/birefnet-lite-512) — solid/blur fills & tool handoff) |
| Colour | Picker, HEX/RGB/HSL, palette from image, CSS vars, WCAG contrast checker with auto-fix |
| Files | PDF merge, extract/delete, rotate, split to `.zip`, images to PDF ([pdf-lib](https://github.com/Hopding/pdf-lib), MIT); CSV & table converter |

## Run locally

```bash
cp .dev.vars.example .dev.vars   # fill in local VIEW_KEY and ADMIN_TOKEN
npm install
npm run dev        # http://localhost:5173
npm run lint       # oxlint
npx tsc -b         # TypeScript check
npm test           # unit tests
npm run e2e        # browser tests
npm run deploy     # deploy to Cloudflare
```

## Limits

200k characters per doc, 20 images per room (≤1.5 MB each, PNG/JPEG/WebP/GIF), files up to 100 MB each (300 MB per room, always downloaded, never opened inline), 50 people per room, and message rate limits. Rooms expire 2 weeks after the last edit unless pinned.

Across all rooms, per network (one school IP, or one IPv6 /64): 30 uploads, 15 explains and 150 new connections a minute, and 1 GB of uploads a day. Uploads stop when the whole site holds 4 GB (the Free plan allows 5 GB). Explain only answers when someone is editing in the room. These network limits apply in production, where Cloudflare sends `cf-connecting-ip`.

Design notes: [docs/design.md](docs/design.md) · License: [MIT](LICENSE)
