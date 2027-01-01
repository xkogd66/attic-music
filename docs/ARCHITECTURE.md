# attic-music — Architecture

> Codebase walkthrough. Re-aligned with the code on 2026-12-29 (frontend,
> sidecar, chat-server, MCP server, Electron, k8s, CI). The `musiclib.py`
> description in §7 was not re-checked. `docs/DESIGN.md` is the detailed,
> feature-by-feature reference (state, flows, every endpoint); this file is
> the overview.

## 1. What this project is

**attic-music** is a personal, self-hosted, responsive web music player. It is a
thin Vue 3 client for a **Subsonic-compatible server** (specifically **gonic**,
a plain Linux process at `192.168.1.8:4747`, outside k8s), backed by an **NFS
share** of MP3 files. The browser talks to gonic at the public
`https://gonic.ekskog.net` (from `config.json`); the in-cluster backends use the
internal address from `GONIC_URL`. The app is deployed to a private Kubernetes
cluster and reachable at `https://music.ekskog.me` via a Cloudflare tunnel.

The repo is a monorepo containing **five independent pieces**:

| Piece | Location | Tech | Role |
|---|---|---|---|
| Frontend (SPA) | `src/`, `index.html`, `public/`, `vite.config.js` | Vue 3 + Pinia + Vue Router + Tailwind 4 + Vite | The player app itself |
| artist-images sidecar | `artist-images/main.go` (single file, ~1,950 lines) | Go 1.22 | Serves covers/avatars from NFS, writes ID3 tags, runs library-maintenance jobs |
| chat-server | `chat-server/index.js` (single file, ~800 lines) | Node 22, `node:http` | Ask AI (LLM tool loop), scrobbles (ClickHouse), Discogs ratings/style, album of the day |
| MCP server | `mcp-server/` | Node (`@modelcontextprotocol/sdk`), stdio | Lets Claude Code query gonic and the stored ratings |
| Electron wrapper | `electron/` | Electron | Desktop window around the live site; remembered login, mini-player window |

Each backend has its own `package.json` / build / image and is deliberately
**not** part of the Vite build.

## 2. Architecture overview

```
Browser / PWA / Electron (music.ekskog.me)
   │  Cloudflare tunnel ──> nginx (attic-music pods, ns webapps)
   │
   ├── /                  ──> static Vite build (SPA fallback)
   ├── /artist-images/*   ──> artist-images:8080 (Go sidecar)  [covers, avatars, tag writes, jobs]
   │                            └── mounts the NFS share 192.168.1.8:/var/lib/media/music/mp3
   ├── /chat-api/*        ──> chat-server:8090 (Node)          [Ask AI, scrobbles, ratings, style, aotd]
   │                            ├── gonic (internal GONIC_URL) + an LLM provider
   │                            └── ClickHouse music.scrobbles (clickhouse.data:8123 → mjolnir)
   └── /deezer-api/*      ──> https://api.deezer.com/          [CORS shim for manual cover/avatar search]

Browser ──> gonic directly (https://gonic.ekskog.net/rest/*)   [library data, streaming, playlists, scans]
           (nginx has NO /rest location in production)
```

In development, `vite.config.js` proxies `/rest` → gonic,
`/artist-images` → `http://localhost:8081` and `/chat-api` → `http://localhost:8090`
(prefix stripped). There is no dev proxy for `/deezer-api`.

## 3. Frontend (the Vite app)

### 3.1 Boot sequence

1. `index.html` → `src/main.js`: `createApp(App)`, installs Pinia and the
   router, mounts.
2. `App.vue` on mount: if `localStorage['attic-config']` exists, `ready` is set
   at once (first paint from cache); then `config.load()` → `autoLogin()`
   (Electron only) → `ready = true`. Nothing renders before `ready`, so with no
   cache the first load waits on `/config.json`.
   - `config.load()` applies the cached `attic-config` first, then fetches
     `/config.json` — baked into the image by CI, it carries only `server` and
     `username` — applies and saves it (stale-while-revalidate, no `res.ok`
     check), and deletes `localStorage.attic_cfg` (plaintext credentials an
     older build stored — deliberate cleanup).
3. **Credentials live in memory only.** `loggedIn` starts false; until login,
   `App.vue` renders *only* the Login view, and the router guard redirects
   every non-`/login` route to `/login`.

### 3.2 Auth & config (`src/stores/config.js`, `src/views/Login.vue`)

- The `config` store holds `server`, `username`, `password`, `isAdmin`,
  `loggedIn`.
- `Login.vue` asks only for username and password; the server is always
  `config.json`'s `server`. It verifies the credentials with gonic `getUser()`
  (which also returns `adminRole`) and then calls `saveSession(adminRole)`.
- Accounts and the admin flag live in gonic (its own admin page). Non-admins
  get no Tools route/nav, no rescan, no tag/cover editing, no "fix metadata".
  That is UI only; the sidecar and chat-server enforce it server-side (§8).
- There is deliberately **no "remember me"** on the web — every reload/tab
  requires re-login. **Electron exception:** `window.attic` (preload) exposes
  `get/save/clearCredentials`, backed by `electron/main.js`, which keeps the
  credentials in `userData/credentials.bin` encrypted with `safeStorage`
  (refuses to save if encryption is unavailable). `Login.vue` shows a
  "Remember on this Mac" checkbox (default on) only when the bridge exists;
  `autoLogin()` calls `getUser()`, saves the session and replaces `/login`
  with `/aotd`; `config.logout()` clears the stored copy.
- **Sign out**: desktop `SideBar.vue` and the mobile Home top bar (`Home.vue`)
  both run `player.stop()` → `await router.push('/login')` → `config.logout()`
  (this order keeps `App.vue` from rendering a route logged out).
- Browser → gonic uses the Subsonic **hex-encoded password** scheme:
  `p=enc:<hex>` with `v=1.16.1&c=atticweb&f=json`.

### 3.3 Routing (`src/router/index.js`)

Auth-guarded SPA routes (views eagerly imported):

| Route | View | Notes |
|---|---|---|
| `/` | → redirect `/home` | |
| `/home` | Home.vue | Landing page on desktop and mobile; album-of-the-day card when due |
| `/artists`, `/artists/:id` | Artists.vue | Artist grid / artist detail |
| `/albums`, `/albums/:id` | Albums.vue | Album grid / album detail (the only album page) |
| `/playlists`, `/playlists/:id` | Playlists.vue | Playlist list / detail |
| `/search` | Search.vue | Mobile search + Ask AI |
| `/stats` | Stats.vue | Listening stats (desktop nav only) |
| `/aotd` | AlbumOfTheDay.vue | Past albums of the day |
| `/tools` | Tools.vue | Library maintenance — **admin only** (non-admins → `/home`) |
| `/login` | Login.vue | Only route accessible while logged out |

### 3.4 API layer (`src/api/`)

- **`subsonic.js`** — the single wrapper around gonic. `buildUrl()` (auth
  params) + `request()` (unwraps `subsonic-response`, throws on non-`ok`).
  Exposes `getUser`, `authHeaders` (the `X-Auth-*` headers for the sidecar and
  chat-server, §8), `getArtists` (article-stripped sort, letter groups),
  `getArtistGenreMap` (pages every album in 500s; cached as a promise for the
  session, a failure clears it), `getArtist`, `getAlbum`,
  `getAlbumPage`/`getNewestAlbums`/`getRandomAlbums` (`getAlbumList2`),
  playlist CRUD, `startScan`/`getScanStatus`, `search(query, albumCount = 8)`
  (`search3`), `coverUrl`, `downloadTrack`/`downloadZip` (browser-built
  store-only zip). Unused: `ping`, `getSong`, `streamUrl`, `getIndexes`,
  `getDirectory`, `download`, `getArtistCoverMap`, `getArtistInfo`, `scrobble`.
- **`chat.js`** — `askAI(message)` → `POST /chat-api/chat` (with
  `authHeaders`); Discogs ratings: `ratingKey`, `fetchRatings`, `fetchRating`,
  `setRating`, `fetchStyle`. `fetchProviders` is unused.
- **`scrobbles.js`** — `scrobble(track)` → `POST /chat-api/scrobbles`,
  `getRecentScrobbles`, `getScrobbleStats`, `timeAgo`, and
  `findLibraryAlbum({artist, album})` (search3 on the album name; name + artist
  match, else name only; memoized per session, failures not cached).
- **`aotd.js`** — album of the day: `getAlbumOfTheDay`,
  `getAlbumOfTheDayHistory`, `skipAlbumOfTheDay`, `rerollAlbumOfTheDay`,
  `hasToday`, `today`.
- **`lyrics.js`** — manual lyrics (`attic_lyrics_<id>`) → in-memory cache →
  LRCLIB; LRC parsed into `[{time, text}]` (only `[mm:ss.xx]` lines).
- **`covers.js`** — display: `albumCover`, `onAlbumCoverError`, `trackCover`
  (all sidecar URLs); search: `searchAlbumCovers` (MusicBrainz/Cover Art
  Archive, Deezer via `/deezer-api`, Wikipedia) and `searchArtistImages`
  (Wikipedia, Deezer); `sidecarAlbumCover` (post-upload URL + `startScan()`
  after 6 s).
- **`tags.js`** — writes ID3 tags via the sidecar's `/album-tags` and
  `/track-tags`. No caller triggers a scan afterwards (the comment in the file
  saying otherwise is stale).
- **`genres.js`** — 40 genre names, used as **suggestions** in the tag editor;
  free text is accepted.
- **`maintenance.js`** — sidecar job endpoints for the Tools page and "fix
  metadata" (`startEnrich`, `getJob`, …; `getRecentJobs` unused).

### 3.5 Stores

- **`config`** — as above.
- **`player`** (`src/stores/player.js`) — the heart of playback:
  - A **single module-level `Audio` element**; reactive `queue`,
    `currentIndex`, `currentTrack`, `isPlaying`, `shuffle`, `repeat`,
    `currentTime`, `duration`, `volume`.
  - Builds its own `/rest/stream` URL (`format=raw`). Its hex encoding uses
    `charCodeAt`, unlike `buildUrl`'s UTF-8 bytes (differs only for passwords
    outside Latin-1).
  - `timeupdate` scrobbles once past `max(30, min(duration/2, 240))` s via
    `api/scrobbles.js` (chat-server), and updates Media Session position;
    `ended` → repeat replays, else `nextTrack`.
  - Media Session metadata + play/pause/next/prev/seek handlers.
  - Volume persisted to `attic_volume`; mute remembers the pre-mute level.
  - Controls: `playTrack`, `playFromQueue`, `togglePlay`, `nextTrack` (shuffle
    picks only tracks not yet played and stops once all have played),
    `prevTrack` (restart if >3 s in), `addToQueue`, `clearQueue`,
    `jumpToQueue`, `seek`, `setVolume`, `toggleMute`, `stop` (sign-out), `fmt`.
- **`playlist`** — playlist list for TrackItem's `+` menu; `load()` refetches
  on every call (every menu open); `addTrack(playlistId, trackId)`.
- **`ui`** — `dark` (dark mode, `attic_ui_theme`, follows the system until
  picked), `minimal` (mini-player mode, `attic_ui_minimal`, ignored on launch
  in Electron; `setMinimal()` also calls `window.attic.setMini`), and
  `hideSidebar` (not persisted; set by Home while the album-of-the-day card is
  due or shown).
- **`filters`** — genre/year filter state shared by the views and the desktop
  sidebar (`LibraryFilters.vue`). `App.vue`, Artists.vue and Albums.vue call
  `setScope`; each view `publish()`es its option lists; a picked value not in
  the active options is dropped. In memory only. (`yearsExpanded` is written
  but never read.)
- **`jobs`** — sidecar maintenance jobs: `launchJob` → poll `GET /job?id=`
  every 1.5 s; a job the sidecar stops reporting is marked failed after 5
  missed polls; survives route changes, not reloads.
- **`ratings`** — Discogs rating map, loaded once per session (`load(true)`
  forces).

### 3.6 Views

- **Home.vue** — first checks **album of the day** (played on this device
  today → skip; else `/aotd/history`, then `/aotd` if today has no pick). While
  that check runs Home shows "Loading…" and the desktop sidebar is hidden; a
  due album replaces the whole page with a card (Play / Reroll / Skip).
  Otherwise: stale-while-revalidate from `attic-home`, then
  `getNewestAlbums(100)` + `getRandomAlbums(20)`. Desktop: one-row grids
  (`auto-fill minmax(7.5rem,1fr)`, `grid-auto-rows:0`, no bottom padding) —
  "Recently Added" (first 20 distinct artists of the newest 100), "Discover
  Artists" (distinct artists of the 20 random albums), "Discover Albums".
  Mobile: four of each with "Show all ›"; top bar `/logo.png` + "attic music"
  + username + dark toggle + sign out.
- **AlbumOfTheDay.vue** — cover grid of the current cycle's picks, newest
  first; creates today's pick if missing ("Picking today's album…"). Reached
  from the desktop sidebar and the mobile Albums "aotd" chip.
- **Artists.vue** (~625 lines) — `view` is `grid` or `artist` (from the route).
  - Desktop grid: letter bar, Recently Added and Discover Artists rows (wrap,
    capped at 124 px until "Show more"), expandable letter groups of
    `ArtistCard`s; filters live in the sidebar, the header shows a summary +
    Clear.
  - Mobile grid (mounted only when `isMobile`, a `matchMedia` ref — a
    CSS-hidden copy made desktop fetch ~4,600 avatars): search, genre/year
    `<select>`s, sort chips A–Z (with a letter `<select>`) / Added / Discover.
  - Artist detail: avatar button (avatar search modal: Wikipedia + Deezer),
    main albums vs "also appears on…", hover ▶ play on tiles. Clicking an album
    pushes `album-detail` (Albums.vue) with the artist in history state for the
    breadcrumb. No tag editing here.
- **Albums.vue** (~920 lines):
  - Grid: paged `getAlbumList2` (100/page, IntersectionObserver sentinel);
    mobile sort chips whose ids are the `getAlbumList2` types
    (`alphabeticalByName`/`newest`/`random` — `random` loads one page,
    `ponytail:`), plus an "aotd" chip; mobile search filters the paged-in
    albums by name. Filters use only the albums paged in so far. Desktop:
    Recently Added carousel (‹ ›) and a one-row Discover grid. Hover ▶ play.
  - Album detail (however reached): breadcrumb, cover (sidecar
    `albumCover(album, albumPath)` → "Add cover"), artist/year/genre/rating,
    Play / + Queue / Download / fix metadata (admin), admin-only Location
    toggle for the on-disk path, `TrackItem` rows.
  - Tag editing (admin): album modal (title, artist, album artist, year,
    genre with suggestions, rating 0–5) → rating saved first, then
    `/album-tags`; overrides kept in `attic_tags_<id>` + `tagsVersion`
    (`attic_genre_<id>` only read as a legacy fallback). **No scan is
    triggered.** Track edits via `/track-tags`.
  - **Album folder for sidecar calls = `albumPath`** — the first track's gonic
    `path` minus the filename, sent as `&dir=` on every album-level sidecar
    call; `albumDiskIdentity()` (artist/album, with `_diskArtist`/`_diskAlbum`
    overrides) is only the fallback when `albumPath` is empty.
  - Cover search modal (album): Cover Art Archive, Deezer, Wikipedia, via
    `composables/useCoverSearch.js`; pick → bytes fetched with
    `Accept: image/jpeg,image/png` + `cache: 'reload'` → sidecar upload; or
    upload from device.
- **Playlists.vue** — grid with hover-play, "+ New", detail with Play / Queue /
  Download / Delete and removable `TrackItem`s. No rename. "Save queue as
  playlist" lives in the desktop Player.
- **Search.vue** — mobile search (300 ms debounce, artists + albums); the
  **✨ toggle** switches to AI mode (`askAI`, reply + `TrackItem`s). No
  provider dropdown.
- **Stats.vue** — year dropdown (`?year=`), plays-per-year and per-month bar
  charts, a top artists/albums/tracks list with a toggle, total plays; all from
  chat-server `/scrobbles/stats`.
- **Tools.vue** (admin) — library maintenance: rescan sidecar index / gonic,
  album / artist / letter picker, Audit (always visible, incl. whole library),
  tag cleanup, artwork, convert, enrich (MusicBrainz), Discogs ratings; jobs
  via the `jobs` store.

### 3.7 Components

- **`Player.vue`** (desktop footer, `hidden md:flex`) — track info + cover,
  shuffle/prev/play/next/repeat, click-to-seek bar, download current track,
  mute + volume (slider hidden below `lg`), Queue panel (save as playlist,
  clear) and Lyrics panel (synced auto-center, manual paste) — mutually
  exclusive. Chevrons-down minimizes into `CompactPlayer`.
- **`CompactPlayer.vue`** — minimized `h-12` strip; `attic_player_minimized`
  owned by `Player.vue`; minimizing closes the panels.
- **`MiniWindow.vue`** — mini-player mode (`ui.minimal`): the whole window is
  the player; no `md:` gating; Electron resizes to 380×160 always-on-top.
- **`MiniPlayer.vue`** / **`FullPlayer.vue`** (mobile) — bar above the bottom
  nav (`bottom: 64px`) / full-screen slide-up player with queue, Art/Lyrics
  toggle, manual lyrics paste, seek, volume.
- **`BottomNav.vue`** (mobile) — Home / Artists / Albums / Playlists / Search,
  plus Tools for admins.
- **`SideBar.vue`** (desktop, `w-56`, collapsible to a `w-14` icon strip) — top
  to bottom: `/logo.png` (server URL tooltip) + collapse button; a user row
  (sign out, username `· admin`, dark toggle, rescan (admin), mini-player);
  collapsible "Library" nav (Home, Artists, Albums, Playlists, Stats, Album of
  the day, Tools for admins); `LibraryFilters` (artist/album routes only);
  pinned to the bottom: `RecentPlays`, then the search field with **✨ Ask**
  (opens `AskAiModal`). No footer. Hidden entirely while `ui.hideSidebar`.
- **`AskAiModal.vue`** (desktop) — overlay; renders the reply by splitting
  `**bold**` into segments (never `v-html`) plus `TrackItem` rows.
- **`TrackItem.vue`** — reusable track row: #/♪, optional selection checkbox,
  title/artist, duration, edit-tags button, `+` menu (playlists, Add to queue,
  Download, Remove from playlist).
- **`ArtistCard.vue`** — circular avatar (`/artist-images/avatar?name=`,
  letter placeholder on error) + name + album count.
- **`AlbumRating.vue`** — the ` · ★ x` rating, the full detail line, and the
  admin "fix metadata" button (Discogs rating + MusicBrainz year job + Discogs
  style → genre).
- **`BarChart.vue`** — the Stats bar charts.
- **`LibraryFilters.vue`** (desktop sidebar) — Genre/Year dropdowns, `Clear`,
  "Artists/Albums in X from Y" note; "Filters load with the library…" while
  both option lists are empty.
- **`RecentPlays.vue`** — collapsible (collapsed by default) panel of the last
  5 chat-server scrobbles, polled every 30 s even while collapsed; only the
  album is a button (`findLibraryAlbum` → `album-detail`, or "not in
  library").
- **`FolderNode.vue`** — never mounted (dead code).

### 3.8 Image sources

gonic never populates `artist.coverArt` and does not serve standalone
`cover.jpg` files, so covers and avatars come from the sidecar:

- **Artist avatar**: sidecar `/artist-images/avatar?name=<artist>` → letter
  placeholder. Always circular.
- **Album cover** (grids): sidecar `/artist-images/album?artist=&album=` → on
  error, `getAlbum(id)` to learn the folder and retry with `&dir=` → hidden
  image over a 💿 placeholder. Album detail uses `&dir=albumPath` directly →
  "Add cover". Now-playing art uses `trackCover(track)` (same endpoint, `dir`
  from the track path). Always square/rounded.
- gonic `getCoverArt` is used only by Playlists and the Tools album picker.

## 4. artist-images sidecar (Go, single file)

**Purpose:** on-NFS cover art and avatars, ID3 tag writes, and library
maintenance jobs.

- **Index** (`buildMap`): reads `MUSIC_ROOT`, walks
  `<root>/<letter>/<artist>/<YYYY-album>/`, building name maps keyed by
  `normalize()` (accent fold via `accentMap`, lowercase, `&`→`and`,
  non-alphanumerics collapsed, leading article dropped when more words follow).
  Startup builds without tags (fatal if no artist covers — "NFS not ready?"),
  then a tag pass in the background; full rebuild every **30 minutes** and on
  `POST /rescan`. The maps have no locking (handlers read while rebuilds swap
  them).
- **Album folder lookup (`albumDirFor()`)**: `/album`, `/upload`,
  `/album-tags`, `/track-tags` accept `dir` (album folder relative to the
  root, `filepath.Clean("/"+dir)`, must exist). Without it, the name maps are
  used. The maintenance endpoints use the name lookup only.
- **Endpoints** (full table in DESIGN.md §13.1):
  - `GET /album?artist=&album=[&dir=]` — album `cover.jpg`, stat per request,
    `Cache-Control: no-cache` (304 via Last-Modified).
  - `GET /avatar?name=` — artist `cover.jpg`, `public, max-age=86400`.
  - `POST /upload` — `toJPEG` → `cover.jpg` → **202**, then a background
    goroutine embeds the cover (APIC) into every MP3.
  - `POST /upload-avatar?name=` — `squareJPEG` (centre crop, down to ≤150 px);
    falls back to an on-disk scan (`findArtistDir`) for artists added since the
    last index build.
  - `POST /album-tags` (background, 202) / `POST /track-tags` (one file, 200).
  - Jobs (202 + `{id}`, polled via `GET /job?id=` / `GET /jobs`): `/audit`,
    `/cleanup`, `/normalize-cover`, `/re-embed-cover`, `/convert` (ffmpeg),
    `/enrich` (MusicBrainz only), `/enrich-lyrics` (LRCLIB), `/resize-avatars`,
    `/rescan`.
- **`toJPEG()`**: passes JPEG/PNG/GIF through, re-encodes anything else
  (notably **WebP**) as JPEG — gonic can't decode WebP.
- **Auth**: `adminWrites` wraps the mux. GET/HEAD are open; every other request
  needs a **gonic admin**, checked with gonic `getUser` (client id
  `artist-images`) from the `X-Auth-*` headers, cached 5 min under a SHA-256
  of the credentials; 403 otherwise. Refuses to start without `GONIC_URL`.

## 5. chat-server (Node, single file)

- **Routes** (full table in DESIGN.md §13.2): `POST /chat`, `GET /providers`,
  `GET/POST /scrobbles`, `GET /scrobbles/stats`, `GET/POST /ratings`,
  `GET /style`, `GET /aotd`, `GET /aotd/history`, `POST /aotd/skip`,
  `POST /aotd/reroll`. Plain `node:http`, proxied by nginx at `/chat-api/`.
- **Auth**: `whoami()` checks the `X-Auth-*` headers with gonic `getUser`
  (cached 5 min under a SHA-256). `/chat`, `/scrobbles*` and `/aotd*` need a
  user (401); `POST /ratings` needs an admin (403). Upstream failures answer
  **424** (Cloudflare would replace a 5xx body).
- **Agentic loop** (`runChat`, max 5 turns), four tools: `search_music`
  (gonic `search3`), `show_songs` (the exact ids the UI renders — `search3`
  matches loosely), `scrobble_stats` (fixed SQL shapes over the user's
  ClickHouse rows), `discogs_rating` (only with `DISCOGS_TOKEN`).
- **Providers**: `LLM_PROVIDERS` JSON (first = default; `kind` `anthropic` via
  the SDK or `openai` via `fetch` to `<baseUrl>/chat/completions`). Unset →
  Anthropic `claude-sonnet-4-5`. Prod: one DeepSeek provider.
- **Storage**: scrobbles in ClickHouse `music.scrobbles`; ratings and album of
  the day in `/data/ratings.json` and `/data/aotd.json` on the PVC (tmp +
  rename; a corrupt file stops startup).
- **Startup** exits on bad `LLM_PROVIDERS`, a missing provider key, missing
  `GONIC_URL/USERNAME/PASSWORD`, or a corrupt data file.

## 6. mcp-server (Node, MCP protocol)

A minimal **MCP server** that gives Claude Code tools over the same gonic
instance.

- **12 tools**: `ping`, `search`, `list_artists`, `get_artist`, `get_album`,
  `list_playlists`, `get_playlist`, `create_playlist`, `get_album_rating`,
  `list_album_ratings`, `start_scan`, `scan_status`.
- **gonic auth**: token auth (`md5(password + salt)`) for Subsonic endpoints;
  `start_scan` logs in through gonic's admin web form (`/admin/login_do`, plain
  password) and POSTs `/admin/start_scan_inc_do` — **incremental only**,
  deliberately (full scans run an order of magnitude longer — sentriz/gonic#634).
- **Ratings** go through chat-server at `CHAT_API_URL` (default the public
  `https://music.ekskog.me/chat-api`) with `X-Auth-*` token headers.
- Credentials live in a **gitignored** `gonic.env`, loaded by `run.sh`. Env var
  names are legacy `NAVIDROME_*`.
- Runs over stdio, registered with `claude mcp add -s user gonic -- <path>/run.sh`.

## 7. Infrastructure & deployment

### Docker images (3, all pushed to GHCR)
- **attic-music**: Node build of `dist/` → `nginx:alpine` with `nginx.conf`.
  nginx serves `index.html` and `manifest.webmanifest` with `no-cache` (no
  other cache headers are set), gzip on, SPA fallback, and proxies
  `/artist-images/` → `artist-images:8080`, `/chat-api/` → `chat-server:8090`,
  `/deezer-api/` → `https://api.deezer.com/`. No `client_max_body_size`, so
  nginx's 1 MiB default applies to cover uploads.
- **chat-server**: `node:22-bookworm-slim`, `npm ci --omit=dev`.
- **artist-images**: `golang:1.22-bookworm` build (deps pinned in committed
  `go.mod`/`go.sum`; keep `golang.org/x/image` ≤ v0.24.0) →
  `debian:bookworm-slim` with `ffmpeg` and `ca-certificates`.

### Kubernetes (`k8s/`, namespace `webapps`)
- `deployment.yaml` — the Vite app: **2 replicas** spread across nodes,
  readiness probe on `/`, `PodDisruptionBudget` `minAvailable: 1`, 30 s
  unreachable/not-ready tolerations. Applied by hand (CI only does
  `set image`); applying it resets the image to `:latest`.
- `artist-images.yaml` — ConfigMap (`LOG_REQUESTS=false`), Deployment with an
  init container that fails if the NFS mount is empty, a static NFS PV/PVC
  `artist-images-music` (`nfsvers=4.1`), `GONIC_URL` from
  `chat-server-secret`, and a ClusterIP Service.
- `chat-server.yaml` — Deployment (`strategy: Recreate` for the RWO PVC
  `chat-server-data`, 10Mi at `/data`) + Service; env from
  `chat-server-secret` (gonic, `DEEPSEEK_API_KEY`, ClickHouse credentials,
  optional `DISCOGS_TOKEN`); `CLICKHOUSE_URL=http://clickhouse.data:8123`
  (selector-less Service → mjolnir); single-provider `LLM_PROVIDERS`
  (DeepSeek, `kind:"openai"`).
- `chat-server-secret.example.yaml` — template for the secret. ⚠ It contains a
  credential-looking `GONIC_PASSWORD` value, and its `GONIC_URL` is still the
  public `https://gonic.ekskog.net` (the live secret uses the internal
  `http://192.168.1.8:4747` since 2026-12-29 — DESIGN.md §14).
- No probes on artist-images or chat-server; no resource requests/limits.

### CI (`.github/workflows/deploy.yaml`)
On push to `main`, three jobs:
1. **build-attic-music** — writes `public/config.json` with two literal values
   (`server`, `username`), builds/pushes `:latest` + `:<sha>`, then deploys by
   immutable sha via `kubectl set image` + rollout status.
2. **build-artist-images** — only if `git diff HEAD~1 HEAD` touches
   `artist-images/`: build, push, `kubectl apply`, rollout restart (`:latest`).
3. **build-chat-server** — same, path filter `chat-server/`. Editing only
   `k8s/chat-server.yaml` **skips the job** — apply by hand.

The path filters look only at the last commit, so a multi-commit push can skip
a backend build.

### Routing/traffic
- `music.ekskog.me` is DNS'd through **Cloudflare**, and a **remotely-managed
  Cloudflare tunnel** (cloudflared, config in the Zero Trust dashboard, *not*
  in-cluster or in this repo) routes to the cluster. No public
  ingress/LoadBalancer.

### Helper scripts & the musiclib CLI (maintenance tooling)

**`scripts/musiclib.py` — interactive music-library manager (v1.0, ~2,300
lines).** A single menu-driven CLI that replaces ~30 one-off scripts. It is a
pure filesystem tool: it edits tags/artwork directly on the NFS library and
talks to online metadata APIs (MusicBrainz, Last.fm, Deezer, LRCLIB, Cover Art
Archive) — it **never calls gonic**. Menu sections:

- **A. Cover Art**
  - *Normalize artwork* — per album, in order: existing `cover.jpg` in the
    folder → extract the embedded APIC frame (and save it back as `cover.jpg`)
    → fetch from Last.fm (`album.getinfo`, largest of mega/extralarge/large) —
    and in every case embed the result into all the album's MP3s.
  - *Fetch artist thumbs* — artist avatars from Deezer (`search/artist`,
    `picture_xl`/`picture_big`) for artists missing a `cover.jpg`. Both
    fetchers run bytes through `_ensure_real_jpeg()`, which re-encodes
    non-JPEG payloads (notably **WebP**) as real JPEG — the same WebP
    constraint the Go sidecar works around for gonic.
- **B. Tags — Cleanup**
  1. *Sanitize to golden set* — two passes: wipe every tag not in the
     `GOLDEN_TAGS` allowlist (`TIT2 TALB TPE1 TPE2 TRCK TDRC TPOS TCOM TPE3
     APIC TCMP`), then force `GROUPING_TAGS` (`TALB TPE2 TDRC TPOS TCMP`) to
     match the first file of each album.
  2. *Delete sort tags* — `TSOP/TSO2/TSOA/TSOT/TSOS/TSOC/TSOO/XSOP`,
     `TXXX:*sort*`, and the vorbis/easy sort keys, on MP3 and non-MP3 alike.
  3. *Lowercase all text frames* — every ID3 text frame lowercased (the
     library stores artist/album/title in lowercase).
  4. *Set TPE2* — prompt for an Album Artist value and write it to all MP3s.
  5. *Nuclear clean + rename* — **destructive** (requires typing `NUCLEAR` to
     confirm): wipe all tags, rewrite the core tags lowercased (`artist title
     album albumartist tracknumber disc date`), hoist `feat. X` out of the
     artist field into the title, rename files to `NN-NN-title.ext`.
  6. *Rename album folders from tags* — majority year + album tag →
     `YYYY-album_slug`.
  7. *Slugify folder names* — `lowercase_underscore`, `(2) foo` → `2-foo`.
  8. *Tag from filename* — parse `Artist - Title.mp3` / `NN - Title.mp3` into
     `TIT2`/`TPE1`.
- **C. Tags — Enrich**
  - *Fill missing genre/year* — MusicBrainz release + release-group lookups
    (genre: highest-count non-`GENERIC_GENRES` tag; year: earliest release
    date), falling back to Last.fm top tags; a second pass fills the remaining
    albums with the artist's majority genre.
  - *Interactive MusicBrainz tagger* — search → pick a release → applies the
    full tag set per track position (`TIT2 TRCK TPE1 TPE2 TALB TDRC` + front
    cover from the Cover Art Archive), then offers to continue with sibling
    albums of the same artist.
  - *Fetch & embed lyrics* — LRCLIB → `USLT` frame + `.lrc` sidecar per track.
- **D. Audit (read-only)** — golden-tag compliance report (junk tags +
  cross-track conflicts on `TALB/TPE2/TDRC`) and side-by-side tag diffs of two
  files/folders.
- **E. Convert (needs ffmpeg)** — FLAC→MP3 320k, WAV→FLAC (lossless),
  M4A/MP4→MP3 320k (the MP3 conversions delete the original by default).
- **F. Utilities** — split a long MP3 by a cue/timestamp file (ffmpeg
  `-c copy`, outputs `NN-title.mp3`, optional deletion of the original); purge
  macOS junk (`.DS_Store`, `._*`, `__MACOSX`, …).
- **G. Configuration** — Last.fm key, Fanart.tv key, MusicBrainz contact email,
  default library path, persisted to `~/.musiclib.json` (env overrides
  `FANART_API_KEY` / `LASTFM_API_KEY`).
- **H. Workflows (onboarding pipeline)** — 1) interactive per-album tag
  consistency (prompts only on missing/conflicting `TALB`/`TPE2`/`TDRC`, and
  knows a varying `TPE1` with a consistent `TPE2` is a compilation) plus a
  cross-album artist check; 2) batch golden-set sanitize; 3) artwork normalize;
  4) full onboarding (1 → 2 → 3 → lowercase).

Shared infrastructure worth noting: automatic library-hierarchy detection
(`root/letter/artist/album` via depth probing) with level-aware iterators;
tab-completed path prompts that remember the last path; a threaded progress
bar; `dry_run_confirm()` (preview + `[y/N]`) before every destructive action;
SIGINT handling; and per-operation timestamped logs under `~/musiclib_logs/`.
It hard-codes a Fanart.tv API key as the default config and brands itself as a
"Navidrome" manager even though this repo's server is gonic (the script is
server-agnostic — it never touches the server). It overlaps with the Go
sidecar (both write ID3 tags and embed artwork on the NFS share) and with
`artist-setup.py` below.

**`scripts/artist-setup.py`** — run from an artist folder: fetches the artist
avatar (`thumbs -d`), then per-album fetches covers from MusicBrainz → Deezer,
saves `cover.jpg`, and embeds them into MP3 tags via mutagen (a precursor to
musiclib's artwork/tagging features).

**`tools/set-album-artist.py`** — batch sets the Album Artist (`TPE2`) across
an artist folder and renames the folder to the sidecar's naming convention
(`lowercase`, spaces/special → underscores), at artist- or letter-directory
level.

## 8. Key domain rules / data model

- **Library layout on NFS**: `<root>/<first-letter>/<artist_folder>/`
  containing `cover.jpg` (avatar) + `YYYY-album_name_with_underscores/` album
  dirs each with `cover.jpg` + `01-01-track_name.mp3`.
- **Artist folder name == the Album Artist MP3 tag** (e.g. `bob_seger`), *not*
  the track artist. The frontend uses `album.albumArtist || album.artist` when
  building sidecar URLs; the sidecar normalizes both sides identically.
  Album-level calls also send the real folder (`&dir=`), which bypasses this
  match — see §4.
- **Auth styles**:
  - Browser → gonic: hex-encoded password (`p=enc:`), client id `atticweb`.
  - Browser → sidecar / chat-server: `X-Auth-User`, `X-Auth-Salt`,
    `X-Auth-Token` = `md5(password + salt)` with a fresh salt per call
    (`authHeaders()`, `js-md5`). Both servers verify with gonic `getUser` and
    still accept the older `X-Auth-Pass: enc:<hex>`.
  - Backends → gonic: token auth (`md5(password + salt)` per request), client
    ids `chat-server`, `artist-images`, `gonic-mcp`, at the internal
    `GONIC_URL` (chat-server, sidecar).
- **Scrobbling**: the app is its own scrobbler — `player.js` → `POST
  /chat-api/scrobbles` → ClickHouse `music.scrobbles` (per user, lowercased,
  server timestamp). Last.fm and gonic's `scrobble` are no longer used. Recent
  plays and Stats read the same table.

## 9. Notable conventions & quirks

- All components use `<script setup>`; no global registration; Tailwind
  utilities only. `--accent: #B85C38` (`style.css`) is used by `Login.vue` and
  `Player.vue`; the rest of the UI uses amber/stone.
- **Dark mode is a palette swap**: `style.css` redefines Tailwind v4's colour
  variables (`--color-white`, `--color-stone-*`, some `--color-amber-*`) under
  `.dark`. Components carry no `dark:` classes; fix individual spots that look
  wrong rather than adding them wholesale.
- Vue-reactivity rule (documented in README): **no `Set`/`Map` inside objects
  assigned to `ref`** — plain arrays with `.includes()` dedup (e.g.
  `getArtistGenreMap`).
- `ponytail:` comments mark known trade-offs/deferred work (random-album
  paging, fire-and-forget cover embedding, `max_tokens` vs
  `max_completion_tokens`, MAX_TURNS fallback, the session-long genre map).
- `main.js` has a leftover "force rebuild" comment — a cache-busting hack.
- Dead code/assets: `FolderNode.vue`, `public/icons.svg`, `public/favicon.svg`,
  the unused `subsonic.js`/`chat.js`/`maintenance.js` exports listed in §3.4,
  filters `yearsExpanded`, TrackItem's declared-but-never-emitted `queue`
  event (so AskAiModal's `@queue` does nothing), the sidecar's
  `albumCoverMap` (written, never read).
- `index.html` title is "attic-player"; the manifest name is "Attic Music".

## 10. Potential issues / observations worth your attention

1. **Committed credential**: `k8s/chat-server-secret.example.yaml` contains a
   credential-looking gonic password. If it's real, rotate it — this is a
   public repo with CI.
2. **Secret template's `GONIC_URL`** is the public Cloudflare URL; following
   the template would reintroduce the 2026-12-29 outage (DESIGN.md §14).
3. **Dead code**: see §9.
4. **Sidecar reads are public**: GET/HEAD on `/artist-images/...` (covers,
   avatars, `/job`, `/jobs`) are reachable from the internet through nginx;
   every write needs a gonic admin (§4).
5. **Docs**: README.md, this file and DESIGN.md were re-aligned with the code
   on 2026-12-29; DESIGN.md is the detailed reference (its §16).
6. **Hardcoded Fanart.tv API key** in `scripts/musiclib.py` (default in
   `load_config()`) — a committed key in a public repo; same class of concern
   as item 1.
7. **Done 2026-08-24**: musiclib's CLI capabilities (tag cleanup/enrich,
   artwork, audit, convert) were folded into the web app — the sidecar's job
   endpoints (§4) and the Tools page (`Tools.vue`, `src/api/maintenance.js`,
   `stores/jobs.js`). `/enrich` uses MusicBrainz only. `scripts/musiclib.py`
   remains as the standalone CLI (server-agnostic) and overlaps the web path.
8. **Planned (not started): make the Go sidecar the single owner of
   tag-normalization rules.** Today `scripts/musiclib.py` and
   `artist-images/main.go` each reimplement the same golden-tag rules
   independently — a real single-source-of-truth risk, since the two can
   silently drift. Decided approach once picked up:
   - **Full migration**: `musiclib.py` becomes a thin HTTP client for every
     overlapping op — cleanup (golden-set / sort-tags / lowercase /
     tag-from-filename), audit, cover normalize/re-embed, enrich
     (genre+year, lyrics), and convert — calling the sidecar instead of its
     own `mutagen`-based code. musiclib.py keeps only what has no sidecar
     equivalent: nuclear clean+rename, folder rename/slugify, the interactive
     MusicBrainz tagger, utilities, config, and the onboarding workflows
     (which would call the sidecar's HTTP ops internally).
   - **Network path**: the public URL
     (`https://music.ekskog.me/artist-images/...`), same as the frontend. The
     job endpoints are writes, so `musiclib.py` must send gonic-admin
     `X-Auth-*` headers (§8) and gets a configurable base URL.
   - **Blocking prerequisite — format coverage**: the sidecar's cleanup ops
     (`mp3Names(dir)` in `main.go`) only ever touch `.mp3`; `musiclib.py`
     cleans `AUDIO_EXTS = {mp3, flac, ogg, m4a, wav, aiff}`. Decided scope:
     **extend the sidecar to mp3 + FLAC only** before migrating — Vorbis-
     comment read/write for FLAC (`github.com/go-flac/go-flac` +
     `github.com/go-flac/flacvorbis`) behind a canonical-field abstraction, so
     `cleanupGoldenSet`/`cleanupSortTags`/`cleanupLowercase`/
     `cleanupTagFromFilename`/`auditDir`/`enrichGenreYear`/`enrichLyrics` all
     dispatch on file extension instead of assuming ID3. ogg/m4a/wav/aiff stay
     on musiclib's local path.
   - This does **not** touch `/album-tags` / `/track-tags` (the web UI's
     manual tag editor in `Albums.vue`) — those stay mp3-only ID3.
   - New Go dependencies require `go mod tidy` via the documented
     `docker run golang:1.22-bookworm ...` command (DESIGN.md §14) — that step
     is for the user to run, not Claude.
9. **Slow PWA investigation (2026-11-02) — historical.** An avatar upload took
   >3 min and Home avatars >10 min because the Artists view rendered every
   artist's full-size avatar even on desktop, all through one Cloudflare
   tunnel. Fixed then: avatars stored at ≤150 px (`/upload-avatar`,
   `/resize-avatars`), the mobile grid no longer mounts on desktop,
   `getArtistGenreMap()` cached and started after the grid. Home no longer
   calls `getArtists()`; it now waits on the album-of-the-day check instead
   (§3.6).
10. **Slow Home / 424s (2026-12-29)**: Home sat ~30 s on "Loading…" and every
    chat-server call returned 424 because `GONIC_URL` pointed at the
    Cloudflare hostname, which answered `getUser` with HTML. Fixed by setting
    it to the internal `http://192.168.1.8:4747` (DESIGN.md §14).
