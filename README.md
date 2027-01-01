# attic-music

A responsive Vue 3 music player webapp for a Subsonic-compatible server (gonic):
library browsing and playback, its own scrobbling and listening stats, Ask AI
search, album of the day, Discogs ratings, and library maintenance tools.

> 📖 Overview: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Detailed
> feature → file reference: [docs/DESIGN.md](docs/DESIGN.md).

> 🖥️ macOS desktop app: see [docs/STANDALONE-ELECTRON-APP.md](docs/STANDALONE-ELECTRON-APP.md).

## Tech Stack

- **Vue 3** — Composition API with `<script setup>` SFCs throughout
- **Pinia** — state management (player, config, ui, filters, jobs, ratings, playlists)
- **Vue Router v5** — SPA routing with auth guards
- **Tailwind CSS v4** — via `@tailwindcss/vite`; accent color `--accent: #B85C38`
- **Vite** — dev server and build tool
- **No test framework** — none configured

## Commands

```bash
npm install       # install dependencies
npm run dev       # start dev server (http://localhost:5173)
npm run build     # production build → dist/
npm run preview   # serve production build locally
```

## Project Structure

```
mcp-server/      # gonic MCP server for Claude Code — NOT part of the Vite app
electron/        # macOS desktop wrapper around the live site (see electron/README.md) — NOT part of the Vite app
chat-server/     # Node backend — NOT part of the Vite app
  index.js        # Ask AI (LLM tool loop), scrobbles (ClickHouse), Discogs ratings/style, album of the day
  Dockerfile      # → ghcr.io/xkogd66/chat-server
k8s/
  deployment.yaml            # the Vite app (2 replicas + PDB)
  artist-images.yaml         # Go sidecar (+ ConfigMap, NFS PV/PVC)
  chat-server.yaml           # chat-server + LLM_PROVIDERS config + data PVC
  chat-server-secret.example.yaml  # template for chat-server-secret — fill in, never commit
artist-images/
  main.go         # Go sidecar — covers/avatars from NFS, tag writes, maintenance jobs
  Dockerfile      # golang:1.22-bookworm build → debian:bookworm-slim + ffmpeg
scripts/, tools/ # Python library tools, run by hand on the NFS host (never call gonic)
src/
  api/
    subsonic.js   # gonic (Subsonic) client, auth headers for the backends, downloads
    chat.js       # Ask AI + Discogs ratings/style (chat-server)
    scrobbles.js  # scrobble, recent plays, stats, findLibraryAlbum (chat-server)
    aotd.js       # album of the day (chat-server)
    covers.js     # cover/avatar URLs (sidecar) + cover search (CAA, Deezer, Wikipedia)
    lyrics.js     # LRCLIB lyrics + manual lyrics
    genres.js     # 40 genre suggestions for the tag editor
    tags.js       # album/track tag writes via the sidecar
    maintenance.js # sidecar maintenance jobs (audit/cleanup/artwork/convert/enrich)
  composables/
    useCoverSearch.js # cover/avatar search modal state + upload
  stores/
    config.js     # server, credentials (memory only), isAdmin, loggedIn
    player.js     # playback state, queue, shuffle/repeat, scrobble trigger
    playlist.js   # playlist list for the + menu (refetched on every open) + addTrack
    filters.js    # genre/year filter state shared by the views and the sidebar
    ui.js         # dark mode, mini-player mode, hideSidebar
    jobs.js       # running sidecar jobs (Tools page)
    ratings.js    # Discogs rating map
  router/
    index.js      # route definitions + auth/admin guards
  views/
    Login.vue          # username + password
    Home.vue           # landing page (desktop + mobile); album-of-the-day card when due
    AlbumOfTheDay.vue  # past albums of the day
    Artists.vue        # artist grid + artist detail
    Albums.vue         # album grid + album detail (the only album page), tag editing
    Playlists.vue      # playlist list + detail
    Search.vue         # mobile search + Ask AI toggle
    Stats.vue          # listening stats (desktop)
    Tools.vue          # library maintenance (admin only)
  components/
    Player.vue        # desktop footer player + queue + lyrics panels
    CompactPlayer.vue # minimized desktop footer strip
    MiniWindow.vue    # mini-player mode (whole window)
    MiniPlayer.vue    # mobile mini player
    FullPlayer.vue    # mobile full-screen player
    BottomNav.vue     # mobile bottom nav (5 tabs, + Tools for admins)
    SideBar.vue       # desktop sidebar, collapsible
    LibraryFilters.vue # desktop genre/year filter dropdowns in the sidebar
    RecentPlays.vue   # recent scrobbles; album name opens the album
    AskAiModal.vue    # desktop Ask AI overlay (opened by "✨ Ask" in the sidebar search field)
    AlbumRating.vue   # Discogs rating display + "fix metadata" button
    BarChart.vue      # Stats charts
    TrackItem.vue     # track list row
    ArtistCard.vue    # artist grid card with circular avatar
    FolderNode.vue    # unused (never mounted)
  App.vue           # root layout + boot/auto-login
  main.js           # entry point
  style.css         # Tailwind import + root styles + dark-mode palette
```

## Architecture Notes

### Auth & Config
- On load, the app fetches `/config.json` (baked into the image by CI: `server`,
  `username`), using the cached copy in `localStorage['attic-config']` first so
  return visits paint at once
- **Credentials are never persisted.** They live in the Pinia store in memory
  only, so every reload and every new tab requires logging in again. There is
  deliberately no "remember me" — an earlier build stored the password in
  plaintext under `localStorage.attic_cfg`, and `load()` now deletes that key
  on startup to clear it from machines that still have one.
  **Exception — the Electron wrapper** (`electron/`): the login form offers
  "Remember on this Mac", and the credentials are stored encrypted with
  Electron `safeStorage` (Keychain-backed), never as plaintext. On launch
  `App.vue` logs in silently from them and opens `/aotd`; Sign out forgets
  them. Nothing stored or a failed check → the login form
- `Login.vue` asks for username and password only (the server comes from
  `config.json`) and verifies them with gonic `getUser()` before
  `saveSession()` sets `loggedIn` and `isAdmin`
- **Users and admins** are managed on gonic's own admin page. Non-admins get no
  Tools page, rescan, tag/cover editing or "fix metadata"; the sidecar and
  chat-server enforce this server-side by checking the `X-Auth-*` headers
  with gonic
- **Sign out**: the sidebar on desktop, the Home top bar on mobile
- Route guards block all routes until `config.loggedIn` is true (and `/tools`
  unless admin), and `App.vue` renders the library layout only when
  `loggedIn` — logged out, the login screen is the entire component tree

### Routing
- Default route `/` redirects to `/home`
- `/home` → `Home.vue`
- `/artists`, `/artists/:id` → `Artists.vue`
- `/albums`, `/albums/:id` → `Albums.vue`
- `/playlists`, `/playlists/:id` → `Playlists.vue`
- `/search` → `Search.vue`
- `/stats` → `Stats.vue`
- `/aotd` → `AlbumOfTheDay.vue`
- `/tools` → `Tools.vue` (admin only)

### Subsonic API
- All gonic calls go through `src/api/subsonic.js`
- Auth uses the hex-encoded password per Subsonic spec (`p=enc:`); client ID is
  `atticweb`, API version `1.16.1`
- Dev server proxies `/rest` → gonic (see `vite.config.js`); in production the
  browser calls gonic directly at `config.json`'s `server` (nginx has no `/rest`
  route)
- `search(query, albumCount = 8)` returns artists (5), albums (`albumCount`) and
  songs (8); `getArtistGenreMap()` uses plain arrays (not Sets) for Vue reactivity
- `getAlbumPage(size, offset, type)` wraps `getAlbumList2`. `type` defaults to
  `alphabeticalByName` and is what the mobile Albums sort chips switch between
  (`alphabeticalByName` | `newest` | `random`)

### NFS File Structure
- gonic indexes media from an NFS share. The structure of the share is:
./mp3/<first letter in artist name>/<artist_folder>/YYYY-album_name_with_underscore, as below:
/var/lib/media/music/mp3 $ tree | more
.
├── 1
│   ├── !!!
│   │   ├── 2013-thr_er
│   │   │   ├── 01-01-even_when_the_water's_cold.mp3
│   │   │   ├── 01-02-get_that_rhythm_right.mp3
│   │   │   └── cover.jpg
│   │   └── cover.jpg
│   ├── 10,000_maniacs
│   │   ├── 1983-unplugged_on_mtv_preshow
│   │   │   ├── 01-01-how_you've_grown_take_1.mp3
│   │   │   ├── 01-09-how_you've_grown_take_3.mp3
│   │   │   └── cover.jpg
│   │   └── cover.jpg
├── a
│   ├── abba
│   │   ├── 1993-gold
│   │   │   ├── 01-01-dancing_queen.mp3
│   │   │   ├── 01-06-super_trooper.mp3
│   │   │   └── cover.jpg
│   │   └── cover.jpg

### Covers and Artist Images
- gonic does **not** populate `artist.coverArt` and does **not** serve
  standalone `cover.jpg` files via `getCoverArt`. The Go sidecar
  (`artist-images/`) serves both artist avatars and album covers straight from
  the NFS volume
- **Artist avatar**: `/artist-images/avatar?name=<artist>` → letter placeholder.
  Always circular (`rounded-full`); album covers are never circular
- **Album cover**: `/artist-images/album?artist=<albumArtist||artist>&album=<name>`.
  Grid tiles retry once with `&dir=` (folder learned from `getAlbum`), then hide
  the image over a 💿 placeholder. The album detail sends `&dir=` directly and
  shows "Add cover" if it fails. The sidecar answers `no-cache` and stats the
  file per request, so a replaced cover shows at once
- gonic `getCoverArt` is used only by Playlists and the Tools album picker
- **Artist avatars are stored as ≤150×150 JPEGs.** `/upload-avatar` centre-crops
  and scales down every upload (never up), and `POST
  /artist-images/resize-avatars` does the same to the existing library (preview
  by default; `?apply=1` overwrites the originals — no undo; re-runnable).
  Full-size avatars once saturated the single Cloudflare tunnel. Album covers
  are not resized
- **Cover search** (admin): album covers from Cover Art Archive, Deezer and
  Wikipedia (Albums.vue); avatars from Wikipedia and Deezer (Artists.vue).
  Deezer is a manual pick only — never an automatic cover source. Picked images
  are fetched as JPEG/PNG (never WebP) and uploaded to the sidecar; an album
  upload is embedded into the mp3s and triggers a gonic scan after 6 s
- `/album`, `/upload`, `/album-tags` and `/track-tags` take an optional `dir` —
  the album folder relative to the music root, from gonic's track `path`. The
  album detail always sends it, so albums whose tags and folder name disagree
  still resolve. The maintenance/Tools endpoints use the name lookup only
- The artist folder name corresponds to the **Album Artist** mp3 tag (e.g.
  `bob_seger`), not the track Artist tag; the frontend uses
  `album.albumArtist || album.artist` when building sidecar URLs
- The sidecar rebuilds its name index every 30 minutes and on `POST /rescan`
  (Tools page). Request logging is controlled by `LOG_REQUESTS` (ConfigMap
  `artist-images-config`, currently `false`)
- Every sidecar write needs a gonic admin; reads (covers, avatars, job status)
  are public
- In dev, Vite proxies `/artist-images` → `http://localhost:8081`; in
  production, nginx proxies it to the `artist-images` service

### Player
- One HTML5 `Audio` element in the `player` store; Pinia manages queue,
  shuffle (each track once, stops when all have played), repeat, seek, volume
- Stream URLs are authenticated gonic `/stream` endpoints (`format=raw`)
- Media Session metadata and handlers (lock screen / media keys)

### Scrobbling and Stats
- The app is its own scrobbler: past `max(30, min(duration/2, 240))` seconds,
  `player.js` posts the track to chat-server, which stores it per user in
  ClickHouse `music.scrobbles`. Last.fm and gonic's `scrobble` are no longer used
- **Recent plays** (`RecentPlays.vue`, desktop sidebar, collapsed by default):
  last 5 scrobbles every 30 s; only the album name is clickable — it resolves
  via `findLibraryAlbum()` (`src/api/scrobbles.js`) to `album-detail`, or shows
  "not in library"
- **Stats** (`/stats`, desktop only): plays per year and month, total plays,
  top artists/albums/tracks, filterable by year

### Album of the day
- chat-server picks one album per user per day from a shuffled queue (no repeats
  in a cycle), so every device sees the same album. Home shows it as a full-page
  card (Play / Reroll / Skip) until it has been played on that device; Skip
  holds for the account on every device. `/aotd` lists the current cycle's picks

### Downloads
- `downloadTrack(track)` fetches the song as a blob and saves it as
  `Artist - Title.ext`
- Song: `TrackItem` `+` menu → "Download", and a download icon in the desktop
  `Player.vue` for the current track
- Album/playlist: the Download button zips the checked tracks (`TrackItem`
  `selectable` checkboxes) or, with nothing checked, the whole album/playlist —
  `downloadZip` builds a store-only zip in the browser; one track = plain file

### Playlists
- Playlists are fully server-side (gonic); CRUD is in `subsonic.js`
- `TrackItem`'s `+` menu lists playlists (refetched on every open) plus "Add to
  queue" and "Download"; the dropdown is self-contained in the component

### TrackItem
- Used in album detail (`Albums.vue`), playlist detail, Ask AI results
- Grid `28px 1fr [1fr on md] 44px 56px` (# / Title / Artist / Time / action);
  on mobile the artist is a subtitle under the title

### Album Tag Editing (admin, Albums.vue)
- The album Edit modal writes Title, Artist, Album Artist, Year and Genre to
  every mp3 in the folder via the sidecar (in the background), plus a manual
  Rating (0–5)
- Genre is free text with a dropdown of 40 suggestions (`src/api/genres.js`);
  `@mousedown.prevent` keeps focus
- Edits are also kept in `localStorage` under `attic_tags_<albumId>`; a
  `tagsVersion` ref forces the display to recompute. **No gonic scan is
  triggered** — run a rescan (sidebar or Tools) for gonic to see the new tags

### Responsive Layout
- Desktop: sidebar + main content + footer player
- Mobile: full-width content + mini player + full-screen player modal + bottom
  nav (5 tabs, 6 for admins)
- Breakpoint is Tailwind's `md:` (768px)

### Desktop Sidebar (SideBar.vue)
- Top to bottom: logo (server URL is its tooltip) + collapse button → user row
  (Sign out · current user `· admin` · dark-mode toggle · rescan (admin) · mini
  player) → collapsible "Library" nav (Home, Artists, Albums, Playlists, Stats,
  Album of the day, Tools for admins) → `LibraryFilters` (Artists/Albums routes
  only) → pinned to the bottom: Recent plays, then the search field with
  **"✨ Ask"** (opens `AskAiModal`). No footer
- Layout rules: every section is `px-4` with `px-2` inside, so all text sits on
  one 24px left edge; sections are separated by spacing, **no divider lines**;
  every section heading uses the same `text-xs font-medium uppercase
  tracking-widest text-stone-600`
- **Collapsible**: `«` shrinks it to a `w-14` strip of nav icons; not persisted
- Rescan (`startScan`, polls `getScanStatus` every 30s); the icon spins while a
  scan runs
- Hidden while Home shows the album-of-the-day card

### Dark Mode
- Toggled by the moon/sun button (sidebar user row on desktop, Home top bar on
  mobile) via `ui.toggleDark()`; sets the `dark` class on `<html>`
- Choice saved in `localStorage.attic_ui_theme` (`dark` | `light`); until one is
  picked, the app starts in the system's `prefers-color-scheme`
- **It is a palette swap, not `dark:` classes**: `src/style.css` redefines the
  Tailwind v4 colour variables under `.dark` — the stone scale is reversed,
  `white` becomes the dark panel colour, amber tints go dark for backgrounds and
  light for text. Fix any spot that looks wrong individually rather than adding
  `dark:` everywhere
- Known/likely rough spots (unverified): `text-white` over `bg-black/…`
  overlays turns dark; the 1px black `img` hairline is invisible on dark; a
  light flash on load before the class is applied; the collapsed sidebar has
  no toggle; on mobile the toggle is on Home only

#### iOS rules — do not "simplify" these away
- The app root in `App.vue` is `h-[100dvh]` on mobile, **not** `h-screen` /
  `100vh`. On iOS `100vh` is the viewport *without* the browser chrome, so the
  app lays out taller than the visible area and the bottom nav ends up under
  Safari's toolbar. Desktop sizes from `html, body, #app {height:100%}` instead.
- `src/style.css` forces `input, select, textarea` to `font-size: 16px !important`
  below the `md` breakpoint. WebKit zooms the page in whenever a focused control is
  under 16px, and it does not zoom back out — every iOS browser is WebKit, so this
  affects Safari, DDG and Edge alike. The `!important` is load-bearing: Vue scoped
  styles are unlayered, so `Login.vue`'s `.input[data-v-…]` (specificity 0,2,0)
  beats a bare `input` rule without it.

### Mobile Navigation (BottomNav)
- Tabs: Home, Artists, Albums, Playlists, Search, plus Tools for admins — all
  lucide icons. Stats and Album of the day have no tab (the Albums page has an
  "aotd" chip)

### Home Page (Home.vue)
- Landing page on desktop and mobile. First it checks the album of the day
  ("Loading…" meanwhile); otherwise it renders from the `attic-home` cache, then
  refreshes from `getNewestAlbums(100)` + `getRandomAlbums(20)`
- Mobile top bar: `public/logo.png` + "attic music" + username + dark toggle +
  sign out
- Mobile: three rows of four — **Recently Added Artists**, **Recently Added
  Albums**, **Discover Albums** — each with `Show all ›`
- Desktop: Recently Added (artists), Discover Artists, Discover Albums as
  single-row grids (`auto-fill minmax(7.5rem,1fr)` with `grid-auto-rows:0`, so
  only the first row shows). Keep those rows free of bottom padding — collapsed
  rows overflow into it

### Desktop Footer Player
- Below `lg` the track info narrows and the volume slider is hidden so
  Lyrics/Queue always fit
- Can be **minimized** to `CompactPlayer.vue` (`h-12` strip). State is
  `attic_player_minimized` in `localStorage`; minimizing closes the Queue/Lyrics
  panels

### Mini-player mode (desktop PWA)
- The sidebar's `PanelLeftClose` button turns the whole app into a mini player
  (`MiniWindow.vue`: cover, title/artist, scrubber, prev/play/next). The sidebar
  and every view are unmounted; playback is untouched. State is
  `attic_ui_minimal` in `localStorage`, so the PWA/browser reopens in mini mode
  (the Electron wrapper always starts in full mode and resizes its window to
  380×160)
- **The page cannot resize its own window** in a browser/PWA: shrink it by hand
  once. The layout ignores the `md` breakpoint, so a small window does not flip
  to the mobile UI

### Artists Page (Artists.vue)
- **Desktop**: letter bar, Recently Added and Discover Artists rows (capped
  until "Show more"), expandable letter groups; filters are in the sidebar
- **Mobile**: search box + Genre/Year dropdowns, sort chips `A–Z` (with a letter
  dropdown) | `Added` | `Discover`, all ordered client-side over the full
  in-memory index (`Added` ranks by the newest-100 albums; `Discover` re-rolls
  random keys in a `watch`, not in the computed)
- The mobile grid is mounted only when `isMobile`
  (`matchMedia('(max-width: 767px)')`) — a CSS-hidden copy on desktop still made
  the browser fetch every avatar. Don't revert it to a plain `md:hidden`.
- `getArtistGenreMap()` is cached for the session and starts after the grid loads
- Artist detail: avatar (click to change, admin), main albums and "also appears
  on…"; clicking an album opens it in `Albums.vue`. The breadcrumb letter is
  lowercase — don't apply `uppercase` CSS to it

### Albums Page (Albums.vue)
- Genre and year filters: **mobile** native dropdowns in the header,
  **desktop** in the sidebar (`LibraryFilters.vue`), both via the `filters`
  store. Options and results cover only the albums paged in so far (pages of
  100); a filter matching nothing yet keeps paging
- **Mobile sort chips**: `A–Z` | `Added` | `Discover`, whose ids *are* the
  `getAlbumList2` types, so changing sort re-pages from the server. `Discover`
  (`random`) loads one page only (`ponytail:` comment in the paging code). Plus
  a mobile search box over the loaded albums and an "aotd" chip
- **Desktop only**: Recently Added carousel (arrow buttons) and a one-row
  Discover grid
- Album detail: cover, Play / + Queue / Download / fix metadata (admin), tag
  editing, track list

### Search (SideBar + Search.vue)
- Desktop search is in the sidebar; results show Artists, Albums and Songs; a
  song click plays that single song
- Mobile has a dedicated `/search` route (artists + albums)
- **Ask AI is separate from search on desktop** — the "✨ Ask" button opens
  `AskAiModal.vue`. On mobile the ✨ toggle in `Search.vue` switches the view
  into AI mode. See [Chat Server](#chat-server)

### Lyrics
- Source: **LRCLIB** (`https://lrclib.net/api/get`) — free, no auth, CORS-enabled
- `src/api/lyrics.js`: manual lyrics → in-memory cache → LRCLIB by artist +
  title + album + duration; returns `{ plain, synced }` or `null`
- Synced lyrics are parsed from LRC (`[mm:ss.xx] text`) into `[{ time, text }]`;
  the active line follows `player.currentTime`
- Fetched only when a lyrics panel is open
- Manual lyrics can be pasted in both lyrics panels and are saved to
  `localStorage` (`attic_lyrics_<trackId>`)
- **Mobile (FullPlayer)**: Art / Lyrics toggle; **Desktop (Player)**: "Lyrics"
  next to "Queue", mutually exclusive panels

## MCP Server

`mcp-server/` is a standalone Node MCP (Model Context Protocol) server that
lets Claude Code query and manage this app's gonic backend directly (search,
artists/albums/playlists, stored Discogs ratings, incremental library scans,
scan status — 12 tools). It started as its own project and was merged into this
repo on 2026-08-18.

It is **independent of the Vite app**: its own `package.json`, own
`node_modules`, not built or deployed by anything in this README's
Commands/Deployment sections. See `mcp-server/README.md` for setup. Its
credentials file (`mcp-server/gonic.env`) is gitignored — never commit it.

## Chat Server

`chat-server/` is the app's Node backend. It is **not** the MCP server and
shares no code with it: separate `package.json`, separate image, separate
deployment.

**What it does.** Single file, `chat-server/index.js`, plain `node:http`, no
framework, proxied by nginx at `/chat-api/`:

| Route | Purpose |
|---|---|
| `POST /chat`, `GET /providers` | Ask AI |
| `GET/POST /scrobbles`, `GET /scrobbles/stats` | scrobbles and stats (ClickHouse) |
| `GET/POST /ratings`, `GET /style` | Discogs ratings and style |
| `GET /aotd`, `GET /aotd/history`, `POST /aotd/skip`, `POST /aotd/reroll` | album of the day |

Every caller is identified by the `X-Auth-*` headers, checked with gonic
`getUser`; `/chat`, `/scrobbles*` and `/aotd*` need a user, `POST /ratings` an
admin. Upstream failures answer **424** (not 5xx, which Cloudflare would
replace with its own page).

**Ask AI.** A small agentic loop (`runChat`, max 5 turns) with four tools:

- `search_music` — a gonic `search3` call. Callable repeatedly; results
  accumulate into deduped maps keyed by id.
- `show_songs` — takes the ids the model wants displayed. **This is what the
  app renders.**
- `scrobble_stats` — the user's own listening history (fixed SQL shapes).
- `discogs_rating` — only offered when `DISCOGS_TOKEN` is set.

`show_songs` exists because `search3` matches loosely: asking for David
Bowie's "Let's Dance" also returns Chris Rea, Ramones and Blondie tracks. The
model states a count and passes exactly those ids. Ids not in any search result
are dropped, and if it never calls `show_songs`, the server returns everything
found. The prose reply is deliberately a sentence or two.

**Providers.** Two kinds: `anthropic` (the Anthropic SDK) and `openai` (any
OpenAI-compatible `/chat/completions` endpoint). Anthropic's block format is the
internal shape; the OpenAI path is translated at the edge in `callModel`. Only
`@anthropic-ai/sdk` is a dependency; the OpenAI path is a plain `fetch`.

The list comes from `LLM_PROVIDERS`, a JSON array; the **first entry is the
default**. Each entry needs `id`, `model` and `kind`; `label` defaults to `id`;
`baseUrl` (default `https://api.openai.com/v1`) and `apiKeyEnv` (default
`OPENAI_API_KEY`) apply to `openai` entries.

```json
[
  { "id": "claude", "label": "Claude Sonnet", "kind": "anthropic", "model": "claude-sonnet-4-5" },
  { "id": "gpt",    "label": "GPT-4o mini",  "kind": "openai",    "model": "gpt-4o-mini" },
  { "id": "llama",  "label": "Llama 3 (local)", "kind": "openai", "model": "llama3",
    "baseUrl": "http://ollama:11434/v1", "apiKeyEnv": "OLLAMA_API_KEY" }
]
```

Unset `LLM_PROVIDERS` falls back to a single Claude Sonnet entry. Startup fails
fast on malformed JSON, a bad entry, a missing key for any listed provider,
missing `GONIC_*`, or a corrupt data file.

| Env var | Default | Notes |
|---|---|---|
| `LLM_PROVIDERS` | one Claude Sonnet entry | JSON array, first entry is the default |
| `ANTHROPIC_API_KEY` | — | Required if any entry is `kind: "anthropic"` |
| `OPENAI_API_KEY` | — | Required for `openai` entries with no `apiKeyEnv` |
| `GONIC_URL`, `GONIC_USERNAME`, `GONIC_PASSWORD` | — | Always required. `GONIC_URL` must be the **internal** gonic address (`http://192.168.1.8:4747`), not the Cloudflare hostname |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | user `default` | Scrobbles |
| `DISCOGS_TOKEN` | — | Optional; enables Discogs fetches |
| `DATA_DIR` | `/data` | `ratings.json`, `aotd.json` |
| `PORT` | `8090` | |

**Client.** The app is single-provider (DeepSeek in prod): `askAI(message)`
never names a provider and no picker is shown. To add a picker back, configure
several entries and render the `/providers` list again.

Desktop and mobile split deliberately:

- **Desktop** — the "✨ Ask" button in the sidebar search field opens
  `AskAiModal.vue`, a centered overlay with its own input and full-width
  `TrackItem` rows. The 224px sidebar was too narrow for a reply and a list.
- **Mobile** — `Search.vue` keeps the inline ✨ toggle that flips the search
  view into AI mode.

**Discogs ratings.** `GET /ratings` returns every stored rating; `POST
/ratings?artist=&album=[&force=1]` (admin) fetches one from Discogs and stores
it in `/data/ratings.json` (PVC `chat-server-data`). Discogs rates *releases*,
not albums, so an album's rating is the vote-weighted mean over the 5
most-collected releases of its master (~7 API calls; limit 60/min). Fetches are
explicit only — "fix metadata" on an album, the Tools page, and the MCP
`get_album_rating` tool. A manual rating set in the album Edit modal is never
overwritten by Discogs.

**Deployment.** `k8s/chat-server.yaml` — Deployment (`strategy: Recreate`
because of the RWO data PVC) + Service in namespace `webapps`, port 8090, env
from the `chat-server-secret` secret. Its `LLM_PROVIDERS` lists a single
provider — **DeepSeek** (`kind: "openai"`) — so `DEEPSEEK_API_KEY` must exist in
the secret or the pod crashloops. Editing only `k8s/chat-server.yaml` does not
deploy it (CI skips the job); apply it by hand.

`k8s/chat-server-secret.example.yaml` is the template for that secret: copy it
to `chat-server-secret.yaml`, fill it in, apply. **Never commit the filled
copy** — attic-music is a public repo with CI. Note that the template's
`GONIC_URL` is still the public hostname; use the internal address (see the env
table above).

## Deployment

### Docker
```bash
docker build -t attic-music .
docker run -p 8080:80 attic-music
```
Multi-stage build: `node:22-bookworm-slim` compiles the app, `nginx:alpine`
serves `dist/` on port 80 (with the `/artist-images/`, `/chat-api/` and
`/deezer-api/` proxies from `nginx.conf`).

### CI and Kubernetes
Manifests live in `k8s/`, namespace `webapps`. On push to `main`, GitHub Actions
writes `public/config.json` (`server`, `username`), builds and pushes
`ghcr.io/xkogd66/attic-music` (`:latest` + `:<sha>`) and deploys it with
`kubectl set image` to the sha tag. The sidecar and chat-server are rebuilt and
restarted only when the last commit touched `artist-images/` or `chat-server/`.
`k8s/deployment.yaml` (2 replicas, PDB, readiness probe) is applied by hand.
More in [docs/DESIGN.md](docs/DESIGN.md) §14.

## TODO

- [ ] Lyrics: test with a broad range of tracks; consider adding a "not instrumental" check (`data.instrumental === false` from LRCLIB response)

## Conventions

- All components use `<script setup>` — no Options API
- Composables and stores are imported directly; no global registration
- Tailwind utility classes only — no custom CSS beyond root variables and the `.dark` palette in `style.css`
- Network calls live in `src/api/` (views import those functions directly)
- Vue reactivity: never use `Set` or `Map` inside plain objects assigned to `ref` — use plain arrays with `.includes()` deduplication
