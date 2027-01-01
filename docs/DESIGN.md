# attic-music — Design Document

> Written 2026-11-26 from a full read of the source; re-checked against the
> code 2026-12-29. It describes what the code
> **does today**, feature by feature: which files implement it, where its state
> lives, how data flows, and the non-obvious rules. Where README.md or
> ARCHITECTURE.md disagree with this file, this file reflects the code — see
> §16 for the known drift. `scripts/musiclib.py` is not re-documented here;
> ARCHITECTURE.md §7 covers it.
>
> **Keep this file true.** Any change that adds a feature, moves state, or
> changes a flow updates the matching section in the same commit.

---

## 1. System map

```
Browser / PWA / Electron  ── https://music.ekskog.me (Cloudflare tunnel → nginx pod "attic-music", ns webapps)
   │
   ├── /                → static Vite build (nginx, SPA fallback to index.html)
   ├── /rest/*          → NOT proxied in prod: the browser calls gonic directly at the
   │                      server URL the user logs in with (default https://gonic.ekskog.net)
   ├── /artist-images/* → artist-images:8080   (Go sidecar, NFS share mounted)
   ├── /chat-api/*      → chat-server:8090     (Node: Ask AI, scrobbles, Discogs ratings/style, album of the day)
   └── /deezer-api/*    → https://api.deezer.com/ (CORS shim for cover/avatar search only)

gonic            192.168.1.8:4747 (plain Linux process, outside k8s) — indexes NFS
NFS share        192.168.1.8:/var/lib/media/music/mp3 — mounted by the sidecar (nfsvers=4.1)
ClickHouse       on mjolnir (192.168.1.8, outside k8s; HTTP 8123, native 9000→19000). Reached in-cluster via the selector-less Service
                 `clickhouse.data:8123` → endpoints 192.168.1.8. Table music.scrobbles — used by chat-server. Managed by systemd; memory caps (raised 2026-12-16 after
                 Code 241 MEMORY_LIMIT_EXCEEDED on Stats + cgroup OOM-kills): `max_server_memory_usage` 3 GiB in
                 /etc/clickhouse-server/config.d/pv.xml, `MemoryMax=3584M` in /etc/systemd/system/clickhouse-server.service.d/limits.conf.
                 mjolnir (6.7 GiB RAM) is shared with MinIO, Postgres and a desktop session
External APIs    LRCLIB (browser + sidecar), MusicBrainz (browser + sidecar), Cover Art Archive (browser),
                 Wikipedia (browser), Deezer (browser via proxy), Discogs (chat-server),
                 LLM provider (chat-server; DeepSeek in prod)
```

Dev: `vite.config.js` proxies `/rest` → gonic, `/artist-images` → `localhost:8081`,
`/chat-api` → `localhost:8090` (prefix stripped). No dev proxy for `/deezer-api`.

| Piece | Path | Runtime | Image / deploy |
|---|---|---|---|
| Frontend | `src/`, `index.html`, `public/` | Vue 3 + Pinia + Vue Router 5 + Tailwind 4, Vite 8 | `ghcr.io/xkogd66/attic-music`, `k8s/deployment.yaml` |
| Sidecar | `artist-images/main.go` (single file) | Go 1.22, `id3v2/v2`, `x/image` (≤ v0.24.0), ffmpeg | `ghcr.io/xkogd66/artist-images`, `k8s/artist-images.yaml` |
| chat-server | `chat-server/index.js` (single file) | Node 22, `node:http`, `@anthropic-ai/sdk` | `ghcr.io/xkogd66/chat-server`, `k8s/chat-server.yaml` |
| MCP server | `mcp-server/index.js` | Node, `@modelcontextprotocol/sdk`, stdio | local only (`run.sh`) |
| Electron | `electron/main.js`, `preload.js` | Electron, loads the live site | local `.dmg` |
| Scripts | `scripts/*.py`, `tools/set-album-artist.py` | Python, mutagen | run by hand on the NFS host |

---

## 2. Feature → file index

Use this to find code without searching.

| Feature | Files |
|---|---|
| Login, admin vs. user, Electron remembered login | `views/Login.vue`, `stores/config.js`, `App.vue` (`autoLogin`), `electron/main.js`, `electron/preload.js` |
| Users (who may log in, who is admin) | gonic's own admin page — no app code. Enforcement: sidecar `adminWrites`, chat-server `whoami` |
| Route guard | `router/index.js` |
| Layout (desktop sidebar / mobile nav / player modes) | `App.vue`, `components/SideBar.vue`, `components/BottomNav.vue`, `components/Player.vue` |
| Subsonic client (every gonic call) | `api/subsonic.js` |
| Playback, queue, media keys, scrobble trigger | `stores/player.js` |
| Desktop footer player, queue panel, lyrics panel, save queue as playlist | `components/Player.vue` |
| Minimized footer strip | `components/CompactPlayer.vue` |
| Mini-player mode (whole window) | `components/MiniWindow.vue`, `stores/ui.js`, Electron `attic:set-mini` |
| Mobile mini/full player | `components/MiniPlayer.vue`, `components/FullPlayer.vue` |
| Home | `views/Home.vue` |
| Album of the day (card, history page, skip/reroll) | `views/Home.vue`, `views/AlbumOfTheDay.vue`, `api/aotd.js`, `stores/ui.js` (`hideSidebar`), `App.vue`, chat-server `/aotd*` |
| Artists grid / artist detail | `views/Artists.vue`, `components/ArtistCard.vue` |
| Albums grid / album detail (the only album page) | `views/Albums.vue` |
| Genre/year filters | `stores/filters.js`, `components/LibraryFilters.vue`, `views/Artists.vue`, `views/Albums.vue` (both also `setScope`), `App.vue` (scope) |
| Album/track tag editing | `views/Albums.vue`, `api/tags.js`, `api/genres.js`, sidecar `/album-tags`, `/track-tags` |
| Album covers & artist avatars (display) | `api/covers.js` (`albumCover`, `onAlbumCoverError`, `trackCover`), avatar URLs built inline (`components/ArtistCard.vue`, `views/Home.vue`, `views/Artists.vue`), sidecar `/album`, `/avatar` |
| Cover/avatar search + upload | `composables/useCoverSearch.js`, `api/covers.js` (`searchAlbumCovers`, `searchArtistImages`, `sidecarAlbumCover`), sidecar `/upload`, `/upload-avatar`, nginx `/deezer-api/` |
| Playlists | `views/Playlists.vue`, `stores/playlist.js`, `components/TrackItem.vue` (+ menu), `components/Player.vue` (save queue) |
| Downloads (track / zip) | `api/subsonic.js` (`downloadTrack`, `downloadZip`, `makeZip`), `TrackItem.vue`, `Player.vue`, album/playlist views |
| Search (sidebar + mobile) | `components/SideBar.vue`, `views/Search.vue` |
| Ask AI | `components/AskAiModal.vue` (desktop), `views/Search.vue` (mobile toggle), `api/chat.js`, `chat-server/index.js` |
| Lyrics | `api/lyrics.js`, `Player.vue`, `FullPlayer.vue` |
| Scrobbling + recent plays + stats | `stores/player.js`, `api/scrobbles.js`, `components/RecentPlays.vue`, `views/Stats.vue`, `components/BarChart.vue`, chat-server `/scrobbles*` |
| Discogs ratings | `api/chat.js` (`ratingKey`, `fetchRatings`, `fetchRating`, `setRating`, `fetchStyle`), `stores/ratings.js`, `components/AlbumRating.vue` (+ `api/maintenance.js` for fix metadata), `views/Albums.vue` (manual rating, fix metadata button), `views/Tools.vue`, chat-server `/ratings`, `/style`, MCP rating tools |
| Library maintenance (Tools page) | `views/Tools.vue`, `stores/jobs.js`, `api/maintenance.js`, sidecar job endpoints |
| gonic rescan | `SideBar.vue` user row (admin), `Tools.vue` header, `api/covers.js` (after cover upload), MCP `start_scan` |
| Dark mode | `stores/ui.js`, `src/style.css` |
| PWA | `public/manifest.webmanifest`, `public/sw.js` (no-op), `index.html` |

---

## 3. Frontend foundations

### 3.1 Boot and auth
1. `main.js` mounts `App.vue` with Pinia + router. (Line 1 is a stale "force rebuild" comment.)
2. `App.vue` `onMounted`: if `localStorage['attic-config']` exists, `ready = true` straight away (first paint from cache) → `config.load()` → `autoLogin()` → `ready = true`. Nothing renders before `ready`, so with no cache the first load waits on `/config.json`.
3. `config.load()` applies the cached `attic-config` copy first, then fetches `/config.json` (written by CI: `server`, `username`), applies that and saves it to `attic-config` (stale-while-revalidate — same pattern as Home's `attic-home`), and deletes the legacy `localStorage.attic_cfg`.
4. **Credentials persist until Sign out** (`config` store: `server`, `username`, `password`, `isAdmin`, `loggedIn`). In a browser/PWA, `Login.vue` saves `{server, username, password}` to `localStorage['attic-session']` (plaintext); `autoLogin()` (item 8) reads it on every boot, so closing the app never logs out. Only `config.logout()` removes it. A failed `getUser()` at boot (offline, changed password) shows the pre-filled login form but keeps the saved session.
5. `Login.vue` asks only for username and password; the server is always `config.json`'s `server`. `login()` sets config, runs gonic `getUser()` (proves the credentials and returns `adminRole`), then `saveSession(adminRole)` (`isAdmin`, `loggedIn = true`) and pushes `/`. Failure → message.
6. `router.beforeEach`: anything but `login` redirects to `login` while `!loggedIn`; `/tools` redirects to `/home` unless `isAdmin`.
6a. **Users and admin**: accounts live in gonic (created/deleted and admin-flagged on gonic's admin page). Non-admins get no Tools nav/route, no rescan button, no tag Edit / track edit, no cover or avatar change, no "fix metadata". That is only UI; enforcement is server-side: calls that need a user send `authHeaders()` (`X-Auth-User`, `X-Auth-Salt`, `X-Auth-Token: md5(password + salt)`, from `api/subsonic.js`; a fresh random salt per call, via `js-md5`), and the sidecar (every non-GET) and chat-server (`POST /ratings`) refuse non-admins after checking those with gonic `getUser` as `u`/`t`/`s`. Valid answers are cached 5 min keyed on a SHA-256 of the credentials, so no password (or reversible encoding of one) is ever held in memory, and a captured header is useless once its salt is gone. Both servers still accept the older `X-Auth-Pass: enc:<hex>` form as a fallback (same gonic check, `p` instead of `t`/`s`) so a stale open tab keeps working; it can be dropped once every caller is on the token headers (`mcp-server` sends them too).
7. `App.vue` renders the library layout only when `loggedIn`; logged out, the `<RouterView>` (Login) is the whole tree.
7a. **Current user on screen**: `config.username` (the gonic account that logged in) is shown as static text — desktop `SideBar.vue` under the title, next to the sign-out button, mobile Home top bar (`Home.vue`). Admins get a `· admin` suffix; the full `username (admin)` is the tooltip. Display only, no menu.
8. **Electron**: `window.attic` exists → Login shows "Remember on this Mac" (default on) and saves via `attic.saveCredentials`; `autoLogin()` reads `attic.getCredentials()`, checks them with `getUser()`, saves the session, replaces `/login` with `/aotd`. `config.logout()` calls `attic.clearCredentials()`. **Sign out** (`SideBar.vue` `logout` on desktop; the same function in `Home.vue`, a button in the mobile top bar after the dark toggle): `player.stop()` (pauses, drops the stream, empties queue/track) → `await router.push('/login')` → `config.logout()`. The order matters: flipping `loggedIn` first made `App.vue` render the current route (e.g. Albums) logged out with no layout.

### 3.2 Subsonic client (`api/subsonic.js`)
- `buildUrl(endpoint, params)` — `<server>/rest/<endpoint>?u=…&p=enc:<hex(password)>&v=1.16.1&c=atticweb&f=json`; array params repeat the key.
- `request()` — `fetch(…, {cache:'no-store'})`, unwraps `subsonic-response`, throws on `status !== 'ok'`.
- Calls: `ping`, `getArtists` (all artists, sorted ignoring articles `the|a|an|los|las|le|les|el|la|die|das|der|gli|il`, grouped by first letter, non-letters under `#`), `getArtist(id)` → `{info, albums}`, `getAlbum(id)` → `{info, tracks}`, `getSong`, `getAlbumPage(size, offset, type)`, `getNewestAlbums(n)`, `getRandomAlbums(n)`, playlists CRUD (`getPlaylists`, `getPlaylist`, `createPlaylist(name, songIds)`, `updatePlaylist(id, {name, songIdsToAdd, songIndexesToRemove})`, `deletePlaylist`), `startScan`, `getScanStatus`, `search(query, albumCount = 8)` (search3: 5 artists / `albumCount` albums / 8 songs; `findLibraryAlbum` passes 200), `getArtistGenreMap()`, `getUser()` (login, returns `adminRole`), `authHeaders()` (§3.1 6a).
- `getArtistGenreMap()` — pages **every** album (`getAlbumList2` alphabetical, 500/page, first page alone then batches of 6 in parallel) into `{artistId: {genres[], years[]}}` (plain arrays). **Cached as a promise for the whole session**; a failure clears the cache. Never invalidated (ponytail comment) — only a reload refreshes it.
- URL builders: `coverUrl(id, size)` (gonic `getCoverArt`), `streamUrl`, `downloadUrl`.
- Downloads: `downloadTrack(track)` fetches a blob and saves `Artist - Title.ext`; `downloadZip(tracks, name)` fetches each track and builds a **store-only zip** in the browser (`makeZip` + `crc32`); one track → `downloadTrack`.
- Unused in the current UI: `ping`, `getSong`, `streamUrl` (the player builds its own), `getIndexes`, `getDirectory` (only `FolderNode.vue`, itself unmounted), `download`, `getArtistCoverMap`, `getArtistInfo`, `scrobble` (gonic scrobble — superseded by `api/scrobbles.js`).

### 3.3 Stores (Pinia, all setup-style)
| Store | State | Persistence |
|---|---|---|
| `config` | server, username, password, isAdmin, loggedIn | `attic-config` (cached `/config.json`, not credentials) |
| `player` | queue, currentIndex, currentTrack, isPlaying, shuffle, repeat, currentTime, duration, volume | `attic_volume` only |
| `playlist` | playlists (for TrackItem's + menu) | none; `load()` refetches every time the menu opens |
| `filters` | genre, year, scope, opts `{scope, genres, years}`, yearsExpanded (written, never read) | none |
| `ui` | minimal, dark, hideSidebar | `attic_ui_minimal`, `attic_ui_theme` (hideSidebar not persisted) |
| `jobs` | activeJobs, result, busy | none (survives route changes, not reloads) |
| `ratings` | byKey | none; loaded once per session, `load(true)` forces |

### 3.4 localStorage keys (complete list)
| Key | Written by | Meaning |
|---|---|---|
| `attic_volume` | player store | 0–1 |
| `attic_ui_minimal` | ui store | `'1'` = mini-player mode (ignored on launch inside Electron) |
| `attic_ui_theme` | ui store | `dark` / `light`; absent = follow system |
| `attic_player_minimized` | `Player.vue` | `'1'` = compact footer strip |
| `attic_tags_<albumId>` | `saveTagEdits` in Albums.vue | JSON overrides: `title`, `artist`, `albumArtist`, `year`, `genre`, `_diskArtist`, `_diskAlbum` |
| `attic_genre_<albumId>` | **nothing writes it any more** | legacy genre override, still read as a fallback by `displayGenre` |
| `attic_lyrics_<trackId>` | `api/lyrics.js` | manual lyrics text |
| `attic-config` | config store `load()` | last `/config.json` (`server`, `username`, …) — read on boot before the refetch |
| `attic-home` | `Home.vue` | last Home payload `{newestAlbums, randomAlbums}` (§6.1) |
| `attic-aotd-played-<user>` | `Home.vue` | date today's album of the day was played on this device (§6.1) |
| `attic-session` | `Login.vue` (browser/PWA only) | `{server, username, password}` — read by `autoLogin()`, removed only by Sign out (§3.1) |
| `attic_cfg` | nothing | legacy plaintext creds — deleted on every boot |

---

## 4. Layout and navigation

### 4.1 Routes (`router/index.js`)
`/login`, `/home`, `/artists`, `/artists/:id` (`artist-detail`), `/albums`, `/albums/:id` (`album-detail`), `/playlists`, `/playlists/:id`, `/search`, `/tools`, `/stats`, `/aotd`, `/` → `/home`. Views are eagerly imported.

### 4.2 Desktop (`md` ≥ 768px)
- `App.vue`: `SideBar` (unless `ui.hideSidebar`) + `<main><RouterView/></main>`, then `<Player/>`. In mini-player mode (`ui.minimal`) neither layout wrapper renders; only `Player` → `MiniWindow`.
- `SideBar.vue` (`w-56`, collapsible to a `w-14` icon strip via a local, unpersisted `collapsed` ref): `/logo.png` (no text title; server URL tooltip; click toggles it with `config.version`, the deployed short commit SHA, `dev` when absent — local `showVersion`, not persisted) + collapse button → sign out · current user · (right-aligned) dark toggle · rescan (admin only) · mini-player → Library nav, under a collapsible "Library ›" header (local `navOpen`, open by default, not persisted) (**Home, Artists, Albums, Playlists, Stats, Album of the day, Tools**) → `LibraryFilters` (only when `App.vue` passes `showFilters`, i.e. route is artists/artist-detail/albums/album-detail) → pinned to the bottom (`mt-auto`): `RecentPlays` → search field with **✨ Ask** button (results dropdown opens upward). No footer. Collapsed strip shows nav icons only.
- Sidebar search: 300 ms debounce → `search()`; dropdown of artists/albums/tracks; track click plays that single song; outside click closes.
- Layout rules (enforced by convention): sections `px-4` with `px-2` inside (one 24 px text edge), no divider lines, headings `text-xs font-medium uppercase tracking-widest text-stone-600`.

### 4.3 Mobile (< 768px)
- Full-width `<RouterView/>`; `Player` renders `MiniPlayer` (fixed `bottom:64px`, only when a track is loaded), `FullPlayer` (slide-up modal) and `BottomNav`.
- `BottomNav.vue` tabs: Home, Artists, Albums, Playlists, Search, plus Tools for admins only (5 or 6). **Stats has no mobile entry.**
- iOS rules (`style.css`, `App.vue`): root is `h-[100dvh]` on mobile; inputs/selects/textareas forced to 16 px `!important` below `md` (prevents WebKit zoom). Desktop sizes from `html, body, #app {height:100%}` instead of dvh.

### 4.4 Global styling
- `style.css`: Tailwind import, `--accent: #B85C38`, every `img` gets a 1 px black hairline with `border-radius: inherit`, `.dark` palette swap (redefines `--color-white`, `--color-stone-*`, some `--color-amber-*`). Components carry **no** `dark:` classes.

---

## 5. Playback

### 5.1 Player store (`stores/player.js`)
- One module-level `Audio` (`preload='auto'`). Stream URL: `<server>/rest/stream?…&id=<id>&format=raw` (builds its own URL; same `p=enc:` scheme as `buildUrl`, but hex via `charCodeAt` instead of UTF-8 bytes — differs only for passwords outside Latin-1).
- `playTrack(track, list?, index)` replaces the queue when a list is given; `playFromQueue(i)`; `togglePlay`; `nextTrack` (shuffle = random index not yet played since the queue was replaced/cleared, tracked in a `played` set; stops once every track has played; no wrap at end); `prevTrack` (restarts if > 3 s in); `addToQueue`; `clearQueue`; `jumpToQueue`; `seek(event, el)` (click position on a bar); `setVolume`/`toggleMute`; `fmt(secs)`.
- `ended` → repeat replays the same track, else `nextTrack()`.
- **Scrobble**: threshold `max(30, min(duration/2, 240))` s, set on `durationchange`; once crossed, `scrobble(track)` from `api/scrobbles.js` (once per track). See §10.
- Media Session: metadata (artwork = `trackCover(track)`), position state on every `timeupdate`, handlers play/pause/next/prev/seekto.
- Views add whole albums with `player.queue.push(...)` directly (no store action).

### 5.2 Player UIs
| Component | Where | Notes |
|---|---|---|
| `Player.vue` footer | desktop, `hidden md:flex`, `h-20` | track info (cover via `trackCover`), shuffle/prev/play/next/repeat, click-to-seek bar, download current track, mute + volume (slider hidden below `lg`), **Lyrics** (synced auto-center, manual lyrics paste) and **Queue** panels (mutually exclusive, fixed `bottom-20 right-0 w-72`), chevrons-down → minimize |
| `CompactPlayer.vue` | desktop when `attic_player_minimized` | `h-12` strip; cover/chevrons-up expand. Minimizing closes the panels |
| `MiniWindow.vue` | `ui.minimal` | whole window = cover, title, scrubber, prev/play/next, exit. No `md:` gating. Electron resizes the window to 380×160 always-on-top |
| `MiniPlayer.vue` | mobile | thin progress strip, prev/play/next, tap → FullPlayer |
| `FullPlayer.vue` | mobile | queue view toggle, Art/Lyrics toggle, synced lyrics auto-center, manual lyrics paste, seek, volume, transport |

Queue panel: "+ Playlist" saves the whole queue via `createPlaylist(name, ids)`; "Clear" empties it.

### 5.3 Lyrics (`api/lyrics.js`)
Order: manual (`attic_lyrics_<id>`) → in-memory cache by track id → `https://lrclib.net/api/get` (artist, title, album, rounded duration). Returns `{plain, synced}` (synced = `[{time, text}]` parsed from LRC) or `null` (cached too). Fetched only when a lyrics panel is open. Active line = last line whose time ≤ `currentTime`, scrolled into view.

---

## 6. Library views

### 6.1 Home (`views/Home.vue`)
On mount, in parallel: `getNewestAlbums(100)`, `getRandomAlbums(20)` (no `getArtists()`).
- **Cache**: stale-while-revalidate in `localStorage['attic-home']` (`{newestAlbums, randomAlbums}`). If present it renders immediately (no "Loading…"), then the fresh gonic result replaces it and is saved.
- Recent artists = first 20 distinct `artistId`s from newest albums (name = `albumArtist || artist`).
- Discover artists = distinct `artistId`s from the 20 random albums (so ≤ 20).
- **Album of the day**: on mount, an album *played on this device today* ends the check at once (`playedToday()`, `localStorage['attic-aotd-played-<user>']`) → normal Home. Otherwise the server decides whether today is due: `getAlbumOfTheDayHistory()` (`GET /aotd/history`) is checked with `hasToday()` (`api/aotd.js`); an entry for today (`api/aotd.js` local `YYYY-MM-DD`) → normal Home, no entry → `getAlbumOfTheDay()` (chat-server `GET /aotd?date=`, see §13.2 — the server picks, so every device gets the same album that day) and the album card (cover, title, artist, year · tracks · genre + rating, **Play album** / **Reroll** / **Skip**) replaces the whole Home content, with `ui.hideSidebar` (follows `aotdDue`, cleared on unmount) making `App.vue` drop the desktop `SideBar` while it shows. Play = `getAlbum(id)` → `player.playTrack(tracks[0], tracks, 0)` → push `album-detail` (Albums.vue; leaving Home restores the sidebar), and first records the play in `localStorage['attic-aotd-played-<user>']` = today's date: the card is offered on **every** Home visit until it has been played on that device, which is what stops it reappearing when you come back to Home later the same day (next day's date differs, so it self-clears; no timer). That record is **device-local**, unlike skip. **Reroll** (`rerollAotd()` → `rerollAlbumOfTheDay()`, `POST /aotd/reroll`) is for the case "I already listened to the album that got picked": the server drops today's entry from the history — so the discarded album is *not* the album of the day and is *not* marked seen (it stays eligible on a later day) — then draws the next album off the shuffled queue, which is necessarily one not yet seen this cycle. The card stays up with the new album; on failure the previous album stays on screen. Skip clears the card and calls `skipAlbumOfTheDay()` (`POST /aotd/skip`), which is **account-local**: the server records the dismissal for that user and date, so the card stays hidden on every device and across reloads. A skip is stored as a *dismissal*, not a pick — nothing enters the history, so it isn't counted as a seen album and the `/aotd` page keeps listing real picks. `aotdDue` starts `true` synchronously: while it is true and the album hasn't arrived, Home shows "Loading…" with no sidebar, so the normal Home never draws first. Fetch failure = `aotdDue` false → normal Home, retried next visit.
- **Past albums of the day**: sidebar "Album of the day" → `/aotd` (`views/AlbumOfTheDay.vue`): `getAlbumOfTheDayHistory()` (newest first) as a cover grid with the date; if that history has no entry for today it calls `getAlbumOfTheDay()` (opening the page is the trigger that creates today's pick), then re-reads the history so today's album is at the top. Click → `album-detail`. No `BottomNav` tab; on mobile it is reached through the "aotd" chip in Albums' sort row. While today's pick is being created it shows "Picking today's album…"; if the account already skipped today, nothing is picked.
- **Desktop** (`hidden md:block`): Recently Added (artists), Discover Artists, Discover Albums — each a one-row grid (`auto-fill minmax(7.5rem,1fr)`, `grid-auto-rows:0`, no bottom padding).
- **Mobile** (`md:hidden`): Recently Added Artists, Recently Added Albums, Discover Albums — 4 each, `Show all ›` links. Top bar: `/logo.png` (tap toggles it with `config.version`, like the desktop sidebar §4.2) + "attic music" + username + dark toggle + sign out.

### 6.2 Artists (`views/Artists.vue`)
Internal `view` state: `grid` / `artist`, driven by the routes `artists` / `artist-detail`. **There is no album page here**: clicking an album pushes `album-detail` (Albums.vue) with the artist `{id, name, letter}` in the history state, which Albums.vue uses for its breadcrumb. The breadcrumb letter pushes `artists` with `{letter}` in the history state, which expands that group.
- Mount: `filters.setScope('artists')`; `loadArtists()` + `getNewestAlbums(100)` in parallel; **then** `getArtistGenreMap()` (after the grid loads, so its paging doesn't compete). Recent artists = first 20 distinct from newest albums; `addedOrder` for mobile sort.
- **Desktop grid**: letter bar (`# a…z`, toggles + scrolls a collapsed letter group), Recently Added + Discover Artists rows (wrap, `max-height:124px` until "Show more" when >10), then expanded letter groups of `ArtistCard`s.
- **Mobile grid**: mounted only when `isMobile` (`matchMedia('(max-width: 767px)')`) — **do not convert to CSS-hidden**, it made desktop fetch ~4,600 avatars. Search box, native genre/year `<select>`s (lists = `filters.opts`), sort chips A–Z / Added (rank from newest-100) / Discover (random keys re-rolled by a `watch`, not in the computed). A–Z comes with a letter `<select>` that filters by first letter (applies only while sorting A–Z). Avatars `loading="lazy"`.
- **Filters**: `distinctGenres/Years` from `artistGenreMap`; published to the filters store once non-empty. An artist matches when any of its albums has the genre/year.
- **Artist detail**: avatar button (opens avatar search), album grid split by `artistId`: **main albums** (album's `artistId` = this artist; fallback compares names) vs **"also appears on…"** (everything else). Both sorted by year then name. Main-album cards show year · tracks · genre and the rating; "also appears on" cards show the album artist and the rating. Album tiles have a hover ▶ that opens the album and plays it from the first track (same on Albums and Playlists tiles).

### 6.3 Albums (`views/Albums.vue`)
- Mount: `filters.setScope('albums')`, then either: the route has `:id` → **only** `openAlbumById` (no list or carousel fetch, so an album link never waits on, or flashes, the grid); or `loadRecent()` (newest 20 + random 20, desktop carousels) + `loadAlbums()`. Going back from a directly-opened album to `/albums` (the `route.params.id` watcher) loads both then, if the list is still empty.
- Grid vs detail is chosen by the **route** (`route.params.id`), not by `currentAlbum`: `openAlbum`/`openAlbumById` clear `currentAlbum` first, so the detail shows "Loading…" until `getAlbum` returns and "Couldn't load this album." if it fails — never the previously opened album. The grid shows "Couldn't load albums." when a `getAlbumList2` page fails with nothing loaded (`loadError`, reset by `loadAlbums()`); "No albums found" only for a genuinely empty result.
- Paging: `getAlbumPage(100, offset, sort)`; IntersectionObserver on a sentinel; `fillUntilOffscreen()` keeps paging while the sentinel is visible. `random` loads one page then sets `allLoaded` (ponytail).
- Mobile sort chips ids **are** `getAlbumList2` types (`alphabeticalByName` / `newest` / `random`); changing sort publishes empty filter lists and re-pages.
- **Filters**: options and matching come from `album.genre` / `album.year` of the **paged-in albums only**. A filter matching nothing loaded yet keeps paging. Mobile has its own `<select>`s; desktop uses the sidebar.
- Desktop-only: Recently Added carousel (‹ › buttons) and a one-row Discover grid.
- Mobile also has a search box that filters the paged-in albums by name, and an "aotd" chip → `/aotd`.
- Grid: `grid-cols-4` mobile, `auto-fill minmax(100px,1fr)` desktop. Grid and Recently Added tiles show `album.artist`; Discover tiles show `albumArtist || artist`. Artist name click → `openArtistByName` (scans `getArtists()` for an exact name, else `/artists`).
- **Album detail** (however the album was reached): breadcrumb `Artists › letter › artist › title` when opened from an artist (history state), else `Albums › title`; title in the header (with Edit and, admin only when `albumPath` is set, Location buttons); below it the cover with fallback (§7.1) and, beside it, one `text-sm` column: artist (link), year, genre, `AlbumRating full`. Under the cover a pill row: Play / + Queue / Download / fix metadata. Then the "On-disk location" box (`albumPath`; hidden until the Location button toggles it), `TrackItem` rows (editable, selectable).

### 6.4 Album-detail mechanics (Albums.vue)
- `albumPath` = first track's gonic `path` minus filename (e.g. `h/the_high_llamas/2003-beet_maize__corn`). Sent as `dir` on every album-level sidecar call.
- `albumDiskIdentity()` = `_diskArtist`/`_diskAlbum` from `attic_tags_<id>` if saved, else `albumArtist || artist` and `name`. Sent as `artist`/`album`; the sidecar only uses it when `dir` is empty.
- `display{Title,Artist,Year,Genre}` = localStorage override → (genre only: legacy `attic_genre_<id>`) → server value. `tagsVersion` bump forces recompute.
- Selection: `selectedIds` (reset when tracks change); Download zips the selection or the whole album.

### 6.5 Search (`views/Search.vue`, mobile)
300 ms debounced `search()`; shows artists + albums (no songs). ✨ toggle switches to AI mode (submit on Enter/Send → `askAI`), renders reply + `TrackItem`s.

### 6.6 Playlists (`views/Playlists.vue`)
List grid (cover via gonic `coverUrl(pl.coverArt)`), "+ New" (create, then refresh both the view list and the store), detail with Play / Queue / Download (selected or all) / Delete (`confirm()`), `TrackItem removable` → `updatePlaylist(songIndexesToRemove)` then splice locally. Route `/playlists/:id` only resolves playlists already in the list.

### 6.7 `TrackItem.vue`
Grid `28px 1fr [1fr md] 44px 56px`. # column = ♪ when playing, else track number; when `selectable` the checkbox overlays it on hover/focus and replaces it once ticked (playlist index when `removable`). Optional edit-tags button (`editable` → emits `edit`). `+` menu: playlists (store `load()` on every open) → `addTrack`; Add to queue; Download; Remove from playlist (`removable`). Click row → emits `play`.

---

## 7. Covers and avatars

### 7.1 Display
- **Album covers come from the sidecar, not gonic.** `albumCover(album, dir?)` → `/artist-images/album?artist=<albumArtist||artist>&album=<name>[&dir=]`. The sidecar stats `cover.jpg` per request and answers `Cache-Control: no-cache` (304 via Last-Modified), so a replaced cover shows at once.
- Grid tiles: `onAlbumCoverError(e, album)` — first miss fetches `getAlbum(id)` to learn the folder from the first track's path and retries with `dir`; second miss hides the img (💿 placeholder behind it).
- Album detail: `albumDetailCoverSrc = albumCover(album, albumPath)`; error → state `failed` → "Add cover" button.
- Now-playing artwork (footer, compact, mini, mobile, Media Session): `trackCover(track)` = same endpoint with `dir` from the track path.
- gonic `getCoverArt` is only used by Playlists and the Tools album picker.
- **Artist avatars**: `/artist-images/avatar?name=<name>` (sidecar, `max-age=86400`) → on error the letter placeholder. Always circular (`rounded-full`); album covers never circular.

### 7.2 Search and upload (`useCoverSearch` + `api/covers.js`)
- One modal per view: Albums.vue's is album-only (square), Artists.vue's is avatar-only (round). `useCoverSearch` sets a `target` but no view reads it.
- Album candidates, in parallel, streamed into the grid as each answers (8 s timeout each):
  - **Cover Art Archive** — MusicBrainz release search (`release:"…" AND artist:"…"`, retried up to 3× on 503), releases with score ≥ 80 → `coverartarchive.org/release/<id>/front-1200`.
  - **Deezer** — `/deezer-api/search/album` → `cover_xl`.
  - **Wikipedia** — top search hit for `"<album>" <artist> album`, its JPEG/PNG images ≥ 200 px (1000 px thumbs).
- Artist candidates: Wikipedia (lead image + up to 15 embedded photos, logos/icons/svg filtered) and Deezer (exact-name matches only, placeholder `/artist//` URLs dropped).
- Deezer is only ever a **manual pick** here. It previously wrote wrong-album covers across the library when used for automatic matching — never use it as an automatic cover source.
- Pick → `uploadFromUrl` fetches the bytes (`cache:'reload'`, `Accept: image/jpeg,image/png` to avoid WebP) and POSTs them as multipart `cover`; or "Upload from device".
- Album upload → `POST /artist-images/upload?artist=&album=&dir=`; on success `sidecarAlbumCover()` returns the URL with `&t=<now>` **and schedules `startScan()` after 6 s** (so gonic picks up the embedded art).
- Avatar upload → `POST /artist-images/upload-avatar?name=`; URL refreshed with `&t=`.

---

## 8. Genre/year filters

- **Store** (`stores/filters.js`): `genre`, `year` (number), `scope` (`artists`|`albums`), `opts` (option lists of the active scope). `publish(scope, genres, years)` sorts and stores them. Watchers **drop a picked genre/year that is not in the current `opts`** — that is why a value must be in the published list to stay selected.
- `App.vue` sets `scope` from the route name, and Artists.vue / Albums.vue also call `setScope` on mount; `setScope` clears picks and options when the scope changes.
- `LibraryFilters.vue` (desktop sidebar): Genre/Year dropdowns that open upward, `Clear` pill, "Artists in…" / "Albums in X from Y" note; "Filters load with the library…" whenever both option lists are empty (also after a scope published empty lists). The grids show "Loading filters…" when a filter is set before the options arrive.
- **Data sources differ by view:**
  - Artists → `getArtistGenreMap()` (whole library, session-cached).
  - Albums → the albums paged in so far.
- **Freshness after a tag edit** (the 2026-11-26 bug):
  - Albums.vue `saveTagEdits` now also writes the new genre onto the album object in the loaded `albums` list, so the dropdown and filter update immediately. Only `genre` is patched — title/year/artist edits are not reflected in the grid or filters until reload.
  - Artists.vue: the artist filter uses the session-cached genre map and does **not** see edits until a page reload, and then only after a gonic rescan.
  - After any reload, all genres come from gonic again, so they are correct only once a gonic scan has run (none is triggered by saving tags).

---

## 9. Tag editing

Flow (Albums.vue, `saveTagEdits`):
1. Modal fields: Title, Artist, Album Artist, Year (`maxlength=4` + `parseInt`; a non-number is silently skipped), Rating (§11), Genre (free text input with a filtered dropdown of the 40 names in `api/genres.js`; `@mousedown.prevent` keeps focus). Free text is **not** rejected — the list is a suggestion.
2. The rating is saved first (§11); if `setRating` fails the save stops and no tags are written. Then `saveAlbumTags(diskArtist, diskAlbum, albumPath, {title, artist, albumArtist, year, genre})` → `POST /artist-images/album-tags` (multipart). Sidecar maps to `TALB`, `TPE1`, `TPE2`, `TCON`, `TDRC`+`TYER` and writes **every .mp3 in the folder in a background goroutine** (~3.5 s/track over NFS), answering **202 immediately**. Write failures only reach the sidecar log.
3. On 2xx: write `attic_tags_<id>` (fields that differ from the server value; genre always when non-empty; `_diskArtist`/`_diskAlbum` recorded), bump `tagsVersion`, close.
4. **No gonic scan is triggered.** The user runs a rescan (sidebar user row or Tools). The localStorage override keeps the detail view correct meanwhile.

Track edits: `saveTrackTags(diskArtist, diskAlbum, albumPath, <file basename>, {title, artist, track})` → `POST /artist-images/track-tags` → `TIT2`/`TPE1`/`TRCK` on one file (synchronous, 200). The in-memory track object is patched; nothing is stored in localStorage.

---

## 10. Scrobbles, recent plays, stats

**Last.fm is gone.** The app is its own scrobbler; gonic's `scrobble` is no longer called.
- `stores/player.js` → `api/scrobbles.js scrobble(track)` → `POST /chat-api/scrobbles {artist, album, track}` → chat-server lowercases them and inserts `{ts (server time), artist, album, track, username}` into ClickHouse `music.scrobbles` (HTTP interface, `JSONEachRow`).
- **Per user**: every `/scrobbles*` call and `/chat` needs `authHeaders()` (401 otherwise); `username` comes from gonic `getUser`, and recent plays, Stats and the `scrobble_stats` LLM tool only ever read that user's rows.
- `RecentPlays.vue` (sidebar, collapsible, collapsed by default; not persisted): `getRecentScrobbles(5)` every 30 s (`GET /chat-api/scrobbles?limit=5`, newest first) showing track / artist / album / "Xm ago". Only the album is a button: `findLibraryAlbum({artist, album})` (search3 on the album name; exact name + artist match, else exact name only; memoized per session, failures not cached) → `album-detail`, or "not in library" (carried across polls, keyed on artist + track). Album buttons are disabled while a lookup runs. Polling continues while the panel is collapsed and on errors. The `nowplaying` styling never triggers — the API does not return that field.
- `Stats.vue` (`/stats`, desktop nav only): a header year dropdown (All time + years with plays; selection kept in the URL as `?year=`, bad values ignored) and a plays-per-year bar chart (click a bar to select that year, click again to clear; same `year` ref as the dropdown), plays-per-month (12 bars, selected year or all time), a total play count, and one top-50 list with an artists/albums/tracks toggle for the selected year. All via `GET /chat-api/scrobbles/stats?by=artist|album|track|year|month[&year][&artist][&limit]` (limit 1–200, fixed SQL shapes, values bound as ClickHouse query params).

---

## 11. Discogs ratings

- chat-server owns them: `GET /ratings` → the whole map; `POST /ratings?artist=&album=[&force=1]` (**admin only**, 403 otherwise; the MCP server sends its gonic creds) → stored value or fetch-and-store. Stored in `/data/ratings.json` (PVC `chat-server-data`, written via tmp + rename; a corrupt file stops the server from starting). A "no votes" result is stored too.
- **Manual rating**: the album Edit modal (Albums.vue, §9) has a *Rating (0–5)* field, pre-filled from the store. On Save, if it differs from the stored rating (compared as a 1-decimal string; a comma is accepted as decimal point; no client-side range check), `setRating()` (`api/chat.js`) → `POST /ratings?artist=&album=&rating=` (admin only, 0–5, 400 otherwise) stores `{rating, votes: 0, releases: [], manual: true}` under the same key, then `ratings.load(true)`. The detail line shows "★ x · your rating" (no Discogs link). Discogs fetches (fix metadata, Tools, forced or not) never overwrite it — `getRating` returns a stored `manual` entry as is; only saving the modal again changes it. A blank field leaves the stored rating alone (no clearing).
- Algorithm: Discogs search by master (most-owned hit; avoids same-titled singles) → top 5 most-collected versions → each release's rating → vote-weighted mean (2 dp). No master → single most-owned release. ~7 calls per album, Discogs limit 60/min.
- Key: `ratingKey(artist, album)` — NFKD, strip marks, lowercase, drop non-alphanumerics, `artist|album`. **Defined twice — `chat-server/index.js` and `src/api/chat.js` — keep identical.**
- Frontend: `ratings` store loads the map once; `AlbumRating.vue` shows ` · ★ 4.3` on cards (`bare` drops the dot) and, with `full`, the detail rating line. Keyed by `albumArtist || artist` + `name`.
- **"fix metadata" button** (`<AlbumRating fix :save-genre>` — Albums.vue album detail, in the Play / Queue / Download row). `full` carries no font of its own; the parent sets it. One press: (1) `fetchRating(force)` → `ratings.load(true)`; in parallel (2) sidecar `startEnrich(fields=year, overwriteYear, apply)` polled via `getJob` until done — earliest **MusicBrainz** year to TDRC, name lookup only (§12.2); then (3) `fetchStyle` (chat-server `GET /style`, Discogs style or genre) → Albums.vue `saveFetchedGenre` → `/album-tags` genre + `attic_tags_<id>` override + patches the loaded album. Genre waits for the year job because both rewrite the same mp3s. The new year shows only after a gonic rescan (no local override for it).
- Tools page "Discogs rating" fetches sequentially for the selection, stops at the first error, then `ratings.load(true)`.
- Needs `DISCOGS_TOKEN` (optional secret key); without it stored ratings are still served and the LLM tool is not offered.

---

## 12. Library maintenance (Tools page)

### 12.1 UI (`views/Tools.vue` + `stores/jobs.js` + `api/maintenance.js`)
- Header: **↻ Rescan sidecar index** (`POST /rescan` job; disabled while any job runs) and **↻ Rescan library** (gonic `startScan`, polls `getScanStatus` every 30 s).
- Picker modes: **Album** (search3 albums), **Artist** (search3 artists → `getArtist` albums), **Letter** (a–z, `1`; audit only).
- `targets()` → `[{artist, album}]`: album mode uses `albumArtist || artist` + name; **artist mode uses the picked artist's name for every album** (the physical artist folder).
- Audit is always visible ("Audit whole library", plus "Audit letter" in letter mode). Other sections (shown once an album/artist is picked): Tag cleanup (sort-tags / golden-set / lowercase / from-filename; Preview + Apply with `confirm()`), Artwork (normalize / re-embed), Convert (mp3 from flac/m4a/mp4 at a bitrate, or wav→flac; delete originals default **on**), Enrich (genre+year from MusicBrainz, optional overwrite year; lyrics from LRCLIB), Discogs rating.
- One job per target album. `jobs` store: `launchJob(startFn, label)` → push `{id,…}` → poll `GET /job?id=` every 1.5 s → when a job finishes, `result` = the last finished job mapped to `{ok, data}` (audit report or `{changes, applied, op}`). A job the sidecar stops reporting is marked failed after 5 missed polls; a failed start sets `result` to an error. State survives navigating away from `/tools`.
- Footer reminder: tag changes need a gonic rescan.

### 12.2 Sidecar job model
- Every maintenance POST returns **202 `{id}`** and runs `fn` in a goroutine (panic → job error). Jobs touching the same album dir are serialized by a per-dir mutex; different albums run in parallel. Last 50 jobs kept in memory (`GET /jobs` newest first). Job shape: `{id, op, applied, status running|done|error, message, progress, total, error, changes[{file,detail}], data, startedAt, finishedAt}`.
- **These endpoints locate albums by name only** (`albumDirOf(normalize(artist)|normalize(album))`) — they do not accept `dir`. Albums whose tags and folder disagree may 404 ("album directory not found").

---

## 13. Backends

### 13.1 artist-images sidecar (`artist-images/main.go`)
**Index** (`buildMap(root, withTags)`): walks `<root>/<letter>/<artist>/<YYYY-album>/` and builds
`coverMap` (normalize(artist folder) → artist `cover.jpg`), `albumCoverMap` (artist|album → album `cover.jpg`), `albumDirMap` (artist|album → album dir — keyed **both** by folder names and, on the tag pass, by the first mp3's `TPE2`-or-`TPE1` | `TALB`), `artistDirMap`. Startup builds without tags (fatal if no artist covers: "NFS not ready?"), then a tag pass in the background; full rebuild every **30 minutes** and on `POST /rescan`.

`normalize(s)`: accent fold, lowercase, `&`→`and`, split on non-alphanumerics, drop a leading article (`the los las le les el la die das der gli il`) only if more words follow, join.

**Album lookup** (`albumDirFor`): `dir` query param → `filepath.Join(root, Clean("/"+dir))` (cannot escape root; must be an existing dir); else `albumDirOf` name lookup.

| Endpoint | Method | Behaviour |
|---|---|---|
| `/album?artist=&album=[&dir=]` | GET | serve album `cover.jpg`, stat per request, `no-cache` |
| `/avatar?name=` | GET | serve artist `cover.jpg` from `coverMap`, `max-age=86400` |
| `/upload?artist=&album=[&dir=]` | POST multipart `cover` (≤10 MB) | `toJPEG` (JPEG/PNG/GIF untouched, anything else e.g. WebP re-encoded q90) → write `cover.jpg` → **202**, then background `embedCover` (APIC front cover into every mp3; fire-and-forget) |
| `/upload-avatar?name=` | POST multipart `cover` | artist dir from `artistDirMap`, else a live on-disk scan (`findArtistDir`, for artists added since the last index build); `squareJPEG` (centre crop, scale **down** to ≤150 px, q88) → artist `cover.jpg` → 200 |
| `/album-tags?artist=&album=[&dir=]` | POST multipart | TALB/TPE1/TPE2/TCON/TDRC+TYER to every mp3, **background**, 202 |
| `/track-tags?artist=&album=[&dir=]` | POST multipart (`file` basename) | TIT2/TPE1/TRCK to one file, synchronous, 200 |
| `/audit` (`scope=all|letter&letter=` or `artist&album`) | POST | job; report `{folder, trackCount, conflicts, junkTags, missing}`; library/letter mode returns only problem albums |
| `/cleanup?op=sort-tags|golden-set|lowercase|from-filename[&apply=1]` | POST | job |
| `/normalize-cover` | POST | job: first of `cover.jpg, cover.jpeg, cover.png, folder.jpg, folder.jpeg, front.jpg` → `toJPEG` → `cover.jpg` |
| `/re-embed-cover` | POST | job: synchronous `embedCover` |
| `/convert?to=mp3|flac&bitrate&deleteOriginal=1[&apply=1]` | POST | job: ffmpeg per file |
| `/enrich?fields=genre,year[&overwriteYear=1][&apply=1]` | POST | job: MusicBrainz (search by folder-derived names, 1 req/s, retry once on 5xx); genre = most-counted non-generic genre/tag, title-cased; year = earliest found |
| `/enrich-lyrics[?apply=1]` | POST | job: LRCLIB → USLT (+ `.lrc` when synced lyrics exist) |
| `/resize-avatars[?apply=1]` | POST | job: shrink every artist `cover.jpg` to ≤150 px square (tmp + rename; skips already-done) |
| `/rescan` | POST | job: rebuild index now |
| `/job?id=`, `/jobs` | GET | job state |

Tag rules: golden set `TIT2 TALB TPE1 TPE2 TRCK TDRC TPOS TCOM TPE3 APIC TCMP`; grouping tags aligned to the first file `TALB TPE2 TDRC TPOS TCMP`; audit-critical `TALB TPE2 TDRC`. `writeFrames` preserves file mode (id3v2 recreates files 0644). **mp3 only** — FLAC etc. are never tag-edited by the sidecar.

Reachable publicly through nginx at `https://music.ekskog.me/artist-images/…`. GET/HEAD (covers, avatars, `/job`, `/jobs`) are open; **every other request needs a gonic admin** (`adminWrites` wraps the mux: `X-Auth-User`/`X-Auth-Salt`/`X-Auth-Token` — or the older `X-Auth-Pass` fallback — checked with gonic `getUser` at `GONIC_URL` as `u`/`t`/`s`, taken from `chat-server-secret` (the internal `http://192.168.1.8:4747`, see §14); the 5-min cache is keyed on a SHA-256 of the credentials, not the credentials; 403 otherwise). The sidecar refuses to start without `GONIC_URL`.

### 13.2 chat-server (`chat-server/index.js`)
| Route | Purpose |
|---|---|
| `POST /chat {message, provider?}` | LLM tool loop → `{reply, songs, albums, artists}` |
| `GET /providers` | `[{id, label}]` |
| `GET /scrobbles?limit=` (1–100, default 5) | recent plays |
| `POST /scrobbles {artist, album?, track}` | insert (lowercased, server timestamp) → 201 |
| `GET /scrobbles/stats?by=&year=&artist=&limit=` | play counts |
| `GET /ratings`, `POST /ratings?artist=&album=[&force=1]` | Discogs ratings |
| `GET /style?artist=&album=` | Discogs style (else genre) for "fix metadata" (§11); no login required |
| `GET /aotd?date=YYYY-MM-DD`, `GET /aotd/history` | Album of the day (user required). The first call for a new date picks from a **precomputed shuffled queue of album ids per cycle** (`aotd.queues[user] = {cycle, ids, cursor}`, built by paging the whole library once per cycle): take the next id off the queue, skip ids already seen this cycle, `getAlbum` it; ids that no longer exist are skipped (the cursor moves past them). Queue exhausted = cycle over → `cycle + 1` and the new cycle's first pick builds a fresh queue (one retry, at most). **Only the current cycle is kept**: a pick that starts a new cycle drops every older cycle's entries (they no longer affect picks — "seen" only looks at the current cycle), so the history page shows the current pass through the library. One pick in flight per user. Stored `{[username]: [{date, cycle, album}], queues: {[username]: {cycle, ids, cursor}}, dismissed: {[username]: {[date]: true}}}` in `/data/aotd.json` (same PVC, tmp + rename; corrupt file stops startup). History = newest first. |
| `POST /aotd/skip?date=YYYY-MM-DD` | Album of the day (user required). Account-local skip: records `aotd.dismissed[user][date] = true` (keys older than that date dropped on each write) and returns `{dismissed: true}`. A dismissal is not a pick — no history entry, so the album isn't marked seen, no queue slot is consumed, and the cycle counter is untouched. After this, `GET /aotd` for that user and date answers `{dismissed: true}` with no album, which is what hides the Home card on every device; the next date is unaffected, so the skip expires by itself. |
| `POST /aotd/reroll?date=YYYY-MM-DD` | Album of the day (user required). "I already heard today's pick — draw another." Pops every history entry for `date`, so the discarded album is neither today's album of the day nor counted as seen (`cycleState()` won't find it — it can be picked on a later day), then picks again through the normal queue path. The new pick is always different, since `pickAlbum()` skips everything seen this cycle and the queue cursor has moved past the discarded id; it *is* stored in the history, so the fresh pick is the album of the day. Answers `{date, cycle, album}` like `GET /aotd`. `409` when the date is already skipped (`dismissed`) — there is no card to reroll. |

- Upstream failures answer **424** (not 5xx — Cloudflare would replace a 502 body). `/chat` errors are 500.
- Loop (`runChat`, max 5 turns): tools `search_music` (gonic search3, results accumulated by id), `show_songs` (the ids the UI renders; unknown ids dropped; never called → all found songs), `scrobble_stats`, `discogs_rating` (only when `DISCOGS_TOKEN`). Ends on a turn without tool calls. System prompt demands plain prose, 1–2 sentences.
- Providers from `LLM_PROVIDERS` (unset → Anthropic `claude-sonnet-4-5`, needs `ANTHROPIC_API_KEY`; JSON array, first = default; `kind` `anthropic` via SDK or `openai` via fetch to `<baseUrl>/chat/completions`, key from `apiKeyEnv`). Startup exits on bad JSON, a bad entry, a missing provider key, missing `GONIC_*`, or a corrupt ratings file.
- Prod: single DeepSeek provider (`deepseek-v4-flash`). Frontend never sends a provider.
- gonic auth: token (`md5(password+salt)`), client `chat-server`, at `GONIC_URL` (internal `http://192.168.1.8:4747`, see §14). Every request with auth headers runs `whoami()` first, so when gonic is unreachable **every** `/aotd`, `/scrobbles` and `/chat` call (and `/ratings`, `/style` when sent with auth headers) answers 424 — the sidecar answers 403 in the same situation — and Home holds "Loading…" until the album-of-the-day check fails.

### 13.3 MCP server (`mcp-server/`)
12 tools: `ping`, `search`, `list_artists`, `get_artist`, `get_album`, `list_playlists`, `get_playlist`, `create_playlist`, `get_album_rating`, `list_album_ratings` (both via chat-server at `CHAT_API_URL`, default the public `/chat-api`), `start_scan` (gonic admin form login → `/admin/start_scan_inc_do`, incremental only), `scan_status`. Creds in gitignored `gonic.env` (`NAVIDROME_*` names), loaded by `run.sh`.

### 13.4 Electron (`electron/`)
Loads `ATTIC_URL` (default the live site), single instance, external links → default browser. IPC (only from the app origin): `attic:set-mini` (380×160 always-on-top ↔ restore previous bounds), `attic:get|save|clear-credentials` (`userData/credentials.bin`, `safeStorage`-encrypted, refuses without encryption). Unsigned `.dmg` via `npm run dist`.

### 13.5 Scripts (run by hand, never call gonic)
- `scripts/musiclib.py` — interactive library manager (ARCHITECTURE.md §7).
- `scripts/check_covers.py` — read-only, run from the library root: interactively reports artist folders without `cover.jpg`, album folders without `cover.jpg`, and album folders whose name/artist folder won't match their tags under (approximately) the sidecar's normalization (prints the `mv` that would fix it). It differs from the sidecar: it also drops the article `o`, and its NFKD accent fold drops `ß`/`ø` where the sidecar maps them to `ss`/`o`. Needs mutagen.
- `scripts/artist-setup.py`, `tools/set-album-artist.py` — see ARCHITECTURE.md §7.

---

## 14. Deployment

- **CI** (`.github/workflows/deploy.yaml`, on push to `main`):
  1. `build-attic-music` — writes `public/config.json` (`server`, `username`, `version` = 7-char commit SHA), builds/pushes `:latest` + `:<sha>`, then `kubectl set image deployment/attic-music attic=…:<sha>` + rollout status (immutable tag, not a restart).
  2. `build-artist-images` — only if `git diff HEAD~1 HEAD` touches `artist-images/`: build, push, `kubectl apply -f k8s/artist-images.yaml`, rollout restart.
  3. `build-chat-server` — same, path filter `chat-server/`. Editing only `k8s/chat-server.yaml` skips the job → apply by hand.
- **Images**: frontend = node:22 build → `nginx:alpine` with `nginx.conf` (`index.html` and `manifest.webmanifest` no-cache; SPA fallback; gzip). Sidecar = golang:1.22 build → `debian:bookworm-slim` **with ffmpeg**. chat-server = `node:22-bookworm-slim` `npm ci --omit=dev`.
- **Resilience** (added 2026-12-01 after a single node going NotReady took the site down with a Cloudflare 502): `attic-music` runs **2 replicas** spread across nodes (`topologySpreadConstraints` on hostname, `ScheduleAnyway`), has a readiness probe on `/` and a `PodDisruptionBudget` (`minAvailable: 1`). `cloudflared` is scaled to 2 replicas by hand (its manifest is not in this repo). All three deployments here tolerate `node.kubernetes.io/unreachable` and `not-ready` for **30 s** instead of the default 300 s, so pods on a dead node reschedule quickly. `deployment.yaml` is applied by hand (CI only does `set image`).
- **k8s** (ns `webapps`): `attic-music` (2 replicas, `imagePullPolicy: Always`, no init container). `artist-images` (ConfigMap `LOG_REQUESTS=false`; init container fails if the NFS mount is empty; static PV/PVC `artist-images-music` with `nfsvers=4.1` — on 4.2 id3v2 saves hang in an async server-side COPY). `chat-server` (`strategy: Recreate` because of the RWO PVC `chat-server-data` 10Mi; env from `chat-server-secret`; `CLICKHOUSE_URL=http://clickhouse.data:8123` — a selector-less Service in ns `data` that points at ClickHouse on mjolnir, 192.168.1.8; ClickHouse is no longer a pod).
- **`GONIC_URL` in `chat-server-secret` is `http://192.168.1.8:4747`** (changed 2026-12-29 by `kubectl patch`, then rollout restart of `chat-server` and `artist-images`). It was `https://gonic.ekskog.net`, so in-cluster calls went out through Cloudflare and back; Cloudflare answered `getUser` with an HTML page (`Unexpected token '<'` in the chat-server log), every chat-server call returned 424 and Home waited ~30 s on "Loading…". Server-side calls stay inside the home network; only the browser uses the public gonic URL. Symptom to recognise: 424s + `<!DOCTYPE … is not valid JSON` in `kubectl logs deployment/chat-server -n webapps`.
- `k8s/chat-server-secret.example.yaml` is a template — but it currently contains what looks like a real gonic password and a DeepSeek key placeholder; never commit a filled copy. Its `GONIC_URL` is still the public `https://gonic.ekskog.net` (see the bullet above), and it lists Anthropic/Gemini/Ollama keys the deployment never reads (`chat-server.yaml` reads `GONIC_*`, `DEEPSEEK_API_KEY`, `CLICKHOUSE_USER`/`PASSWORD`, optional `DISCOGS_TOKEN`).
- PWA: `manifest.webmanifest` (standalone, dark theme colour), `sw.js` registers but does nothing (no offline cache).
- **Cloudflare tunnel routing**: the tunnel is remotely managed — the `music.ekskog.me` → service mapping lives only in the Cloudflare Zero Trust dashboard (Networks → Tunnels → Public Hostnames), not in the repo or any in-cluster configmap. "Deployed but still see old code" is a routing/rollout question, not browser cache: check the dashboard routes `music.ekskog.me` to the deployment CI updates (`attic-music` in `webapps`), and that its pods run the new image.
- **artist-images Go dependencies**: pinned in committed `go.mod` + `go.sum`; builder `golang:1.22-bookworm` (Go 1.22.12, `GOTOOLCHAIN=local`). Floating deps broke the build on 2026-08-24 when `golang.org/x/image` v0.45.0 declared `go 1.25.0`. Keep `x/image` ≤ v0.24.0 (v0.25.0+ needs go ≥ 1.23); `id3v2/v2` v2.1.4 is fine (go 1.13). No local Go: regenerate after changing imports with
  `docker run --rm -v $PWD/artist-images:/app -w /app golang:1.22-bookworm sh -c "go mod tidy && go build -o /tmp/artist-images ."`
  (`go mod tidy` keeps the explicit pins). Moving to a newer Go: bump the Dockerfile `FROM golang:…` **and** the `go` directive in `go.mod` together, then run the command above.

---

## 15. Known gaps and quirks (observed, not fixed)

- Artists genre filter never reflects tag edits within a session (§8).
- Tag saves never trigger a gonic scan; cover uploads do (after 6 s).
- `/album-tags` write failures are invisible to the UI (background goroutine, log only).
- Maintenance endpoints ignore `dir` (name lookup only).
- `RecentPlays` `nowplaying` branch is dead (API never returns it).
- Mobile has no way to reach `/stats`.
- `TrackItem`'s + menu refetches playlists on every open.
- Dead code: `components/FolderNode.vue` (never mounted), `ping`, `getSong`, `streamUrl`, `getIndexes`, `getDirectory`, `download`, `getArtistCoverMap`, `getArtistInfo`, gonic `scrobble` in `api/subsonic.js`; `fetchProviders` (`api/chat.js`); `getRecentJobs` (`api/maintenance.js`); filters `yearsExpanded`; TrackItem's declared-but-never-emitted `queue` event (AskAiModal's `@queue` does nothing); `useCoverSearch`'s `target`; the sidecar's `albumCoverMap` (written, never read); `public/icons.svg`, `public/favicon.svg`; the `id` param of `sidecarAlbumCover`; legacy `attic_genre_<id>` read path.
- Stale code comments: `api/tags.js` says callers follow up with `startScan()` (none do); `useCoverSearch.js` `uploadFromUrl` and `getSong` still mention Last.fm.
- The sidecar's name maps have no locking: handlers read them while rebuilds swap them and uploads write into them.
- nginx sets no `client_max_body_size`, so cover uploads over 1 MiB are refused by nginx although the sidecar accepts 10 MB.
- CI path filters compare only `HEAD~1..HEAD`; a multi-commit push can skip a backend build.

## 16. Drift in README.md / ARCHITECTURE.md

- **ARCHITECTURE.md** and **README.md** were re-aligned with the code on 2026-12-29 (ARCHITECTURE's `musiclib.py` description in its §7 was not re-checked). Both summarise; this file is the detailed reference — when they disagree, this file wins and the others need fixing.
