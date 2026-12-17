#!/usr/bin/env node
// HTTP backend for natural-language music search: Claude interprets the
// query, calls search_music (Subsonic search3 against gonic), we return the
// raw results plus Claude's short reply. Proxied by nginx at /chat-api/.
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";

const PORT = process.env.PORT || 8090;
const GONIC_URL = process.env.GONIC_URL;
const GONIC_USERNAME = process.env.GONIC_USERNAME;
const GONIC_PASSWORD = process.env.GONIC_PASSWORD;

// Selectable providers, as JSON in LLM_PROVIDERS. kind "anthropic" uses the
// SDK (key from ANTHROPIC_API_KEY); kind "openai" is any OpenAI-compatible
// /chat/completions endpoint (OpenAI, Groq, Together, OpenRouter, Ollama, vLLM).
// The first entry is the default when a request names no provider.
const DEFAULT_PROVIDERS = [
  { id: "claude", label: "Claude Sonnet", kind: "anthropic", model: "claude-sonnet-4-5" },
];

let PROVIDERS;
try {
  PROVIDERS = process.env.LLM_PROVIDERS ? JSON.parse(process.env.LLM_PROVIDERS) : DEFAULT_PROVIDERS;
} catch (err) {
  console.error(`[ERROR] LLM_PROVIDERS is not valid JSON: ${err.message}`);
  process.exit(1);
}

if (!Array.isArray(PROVIDERS) || PROVIDERS.length === 0) {
  console.error("[ERROR] LLM_PROVIDERS must be a non-empty JSON array");
  process.exit(1);
}
for (const p of PROVIDERS) {
  if (!p.id || !p.model || !["anthropic", "openai"].includes(p.kind)) {
    console.error(`[ERROR] provider ${JSON.stringify(p)} needs id, model and kind ("anthropic" or "openai")`);
    process.exit(1);
  }
  const key = p.kind === "anthropic" ? "ANTHROPIC_API_KEY" : p.apiKeyEnv || "OPENAI_API_KEY";
  if (!process.env[key]) {
    console.error(`[ERROR] provider "${p.id}" needs ${key} to be set`);
    process.exit(1);
  }
}

if (!GONIC_URL || !GONIC_USERNAME || !GONIC_PASSWORD) {
  console.error("[ERROR] GONIC_URL, GONIC_USERNAME, GONIC_PASSWORD must be set");
  process.exit(1);
}

const anthropic = PROVIDERS.some((p) => p.kind === "anthropic") ? new Anthropic() : null;

async function subsonic(endpoint, params = {}) {
  const salt = randomBytes(6).toString("hex");
  const token = createHash("md5").update(GONIC_PASSWORD + salt).digest("hex");
  const query = new URLSearchParams({
    u: GONIC_USERNAME,
    t: token,
    s: salt,
    v: "1.16.1",
    c: "chat-server",
    f: "json",
    ...params,
  });
  const res = await fetch(`${GONIC_URL}/rest/${endpoint}.view?${query}`);
  const body = await res.json();
  const r = body["subsonic-response"];
  if (r.status !== "ok") {
    throw new Error(r.error?.message || `Subsonic error (code ${r.error?.code})`);
  }
  return r;
}

// The caller's gonic identity from the auth headers the app sends:
//   X-Auth-User + X-Auth-Salt + X-Auth-Token  (t = md5(password + salt)), or
//   X-Auth-User + X-Auth-Pass                 (`enc:<hex>`, accepted during the
//                                             transition so stale tabs still work)
// Checked with getUser. Valid answers are cached 5 min under a SHA-256 of the
// credentials — never the credentials themselves; no password (or reversible
// encoding of one) is held in memory. null means no or bad credentials.
const authCache = new Map();
async function whoami(req) {
  const u = req.headers["x-auth-user"];
  const salt = req.headers["x-auth-salt"];
  const token = req.headers["x-auth-token"];
  const pass = req.headers["x-auth-pass"];
  const q = new URLSearchParams({ u, v: "1.16.1", c: "chat-server", f: "json" });
  if (u && salt && token) {
    q.set("t", token);
    q.set("s", salt);
  } else if (u && pass) {
    q.set("p", pass);
  } else {
    return null;
  }
  const key = createHash("sha256").update(`${u}\0${salt ?? ""}\0${token ?? pass}`).digest("hex");
  const hit = authCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.user;
  const r = (await (await fetch(`${GONIC_URL}/rest/getUser.view?${q}`)).json())["subsonic-response"];
  if (r.status !== "ok") return null;
  const user = { name: r.user?.username || u, admin: !!r.user?.adminRole };
  authCache.set(key, { user, at: Date.now() });
  return user;
}

// ── Discogs album ratings ───────────────────────────────────────────────
// Discogs rates releases (specific pressings), never albums, so an album's
// rating is the vote-weighted mean over the most-collected releases of its
// master. Fetched only on request and stored in RATINGS_FILE (a PVC), so each
// album costs Discogs calls once. Shared by GET/POST /ratings and the
// discogs_rating tool; the MCP server and the Tools page both go through here.
const DISCOGS_TOKEN = process.env.DISCOGS_TOKEN;
const RATINGS_FILE = `${process.env.DATA_DIR || "/data"}/ratings.json`;
const TOP_RELEASES = 5; // ~7 Discogs calls per album; the limit is 60/min

let ratings = {};
try {
  ratings = JSON.parse(readFileSync(RATINGS_FILE, "utf8"));
} catch (err) {
  // Refuse to start on a corrupt file rather than overwrite it on the next save.
  if (err.code !== "ENOENT") {
    console.error(`[ERROR] cannot read ${RATINGS_FILE}: ${err.message}`);
    process.exit(1);
  }
}

// Mirrored in src/api/chat.js (ratingKey) — keep the two identical.
const ratingKey = (artist, album) =>
  [artist, album]
    .map((s) => String(s).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""))
    .join("|");

async function discogs(path, params = {}) {
  const res = await fetch(`https://api.discogs.com${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Discogs token=${DISCOGS_TOKEN}`, "User-Agent": "attic-music/1.0" },
  });
  if (res.status === 429) throw new Error("Discogs rate limit hit (60 requests/min) — wait a minute and retry");
  if (!res.ok) throw new Error(`Discogs ${path}: HTTP ${res.status}`);
  return res.json();
}

// The first hit can be a same-titled single (U2's "The Unforgettable Fire");
// the most-owned hit is the album.
const mostOwned = ({ results = [] }) =>
  results.sort((a, b) => (b.community?.have ?? 0) - (a.community?.have ?? 0))[0];

// The album's first Discogs style (e.g. "Soul-Jazz"), else its first genre, else null.
// Search results carry style/genre, so this is 1–2 calls and nothing is stored.
async function fetchDiscogsStyle(artist, album) {
  if (!DISCOGS_TOKEN) throw new Error("DISCOGS_TOKEN is not set");
  const q = { artist, release_title: album, per_page: 10 };
  const hit =
    mostOwned(await discogs("/database/search", { ...q, type: "master" })) ||
    mostOwned(await discogs("/database/search", { ...q, type: "release" }));
  return hit?.style?.[0] || hit?.genre?.[0] || null;
}

async function fetchDiscogsRating(artist, album) {
  const q = { artist, release_title: album, per_page: 10 };
  let hit = mostOwned(await discogs("/database/search", { ...q, type: "master" }));
  const isMaster = !!hit;
  // Plenty of releases have no master — rate the single release instead.
  if (!hit) hit = mostOwned(await discogs("/database/search", { ...q, type: "release" }));
  if (!hit) return { rating: null, votes: 0, releases: [] };

  let picked = [hit];
  if (isMaster) {
    const { versions = [] } = await discogs(`/masters/${hit.id}/versions`, { per_page: 100 });
    const collected = (v) => v.stats?.community?.in_collection ?? 0;
    picked = versions.sort((a, b) => collected(b) - collected(a)).slice(0, TOP_RELEASES);
  }

  const releases = [];
  for (const v of picked) {
    const r = (await discogs(`/releases/${v.id}/rating`)).rating;
    if (!r?.count) continue;
    releases.push({
      id: v.id,
      format: [].concat(v.format ?? v.major_formats ?? []).join(", "),
      year: v.released || v.year || "",
      country: v.country || "",
      avg: r.average,
      votes: r.count,
    });
  }

  const votes = releases.reduce((n, r) => n + r.votes, 0);
  const rating = votes ? Math.round((releases.reduce((n, r) => n + r.avg * r.votes, 0) / votes) * 100) / 100 : null;
  return {
    rating,
    votes,
    releases,
    matched: hit.title,
    url: `https://www.discogs.com/${isMaster ? "master" : "release"}/${hit.id}`,
  };
}

// Returns the stored rating, fetching (and storing) only if missing or forced.
// A null rating is stored too: "Discogs has no votes" is also fetched once.
async function getRating(artist, album, force = false) {
  const key = ratingKey(artist, album);
  if (ratings[key] && (!force || ratings[key].manual)) return ratings[key]; // a hand-entered rating beats Discogs, even forced
  if (!DISCOGS_TOKEN) throw new Error("DISCOGS_TOKEN is not set");
  const r = { artist, album, ...(await fetchDiscogsRating(artist, album)), fetchedAt: new Date().toISOString() };
  return saveRating(key, r);
}

function saveRating(key, r) {
  ratings[key] = r;
  writeFileSync(`${RATINGS_FILE}.tmp`, JSON.stringify(ratings));
  renameSync(`${RATINGS_FILE}.tmp`, RATINGS_FILE);
  return r;
}

// ── Album of the day ────────────────────────────────────────────────────
// Per user, one album per (client-local) date, picked here so every device
// gets the same one. No album repeats within a cycle; once every album has
// been shown, cycle + 1 starts over. History { [username]: [{date, cycle,
// album}] } in AOTD_FILE, next to the ratings. Only the current cycle is
// kept: when a pick starts a new cycle, entries from older cycles are dropped
// (they no longer affect picks — "seen" only ever looks at the current cycle —
// and the history page shows the current pass).
//
// Picking is a precomputed shuffled queue per cycle (queues[username]), so the
// library is paged once per cycle, not once per late-cycle day: each day takes
// the next id off the queue and fetches that album. Seen ids are skipped, and
// ids that no longer exist (deleted files) are dropped as they fail.
const AOTD_FILE = `${process.env.DATA_DIR || "/data"}/aotd.json`;
let aotd = {};
try {
  aotd = JSON.parse(readFileSync(AOTD_FILE, "utf8"));
} catch (err) {
  if (err.code !== "ENOENT") {
    console.error(`[ERROR] cannot read ${AOTD_FILE}: ${err.message}`);
    process.exit(1);
  }
}

const albumList = async (params) => (await subsonic("getAlbumList2", params)).albumList2?.album ?? [];

// Every album id in the library, in alphabetical order (500/page), shuffled.
async function buildQueue() {
  const ids = [];
  for (let offset = 0; ; offset += 500) {
    const page = await albumList({ type: "alphabeticalByName", size: 500, offset });
    ids.push(...page.map((a) => a.id));
    if (page.length < 500) break;
  }
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

// The cycle's queue, rebuilt when it is missing, exhausted, or from another
// cycle. `queues` is stored next to the history: { [username]: { cycle, ids,
// cursor } }. The cursor marks how far the queue has been consumed.
async function queueFor(username, cycle) {
  const queues = (aotd.queues ??= {});
  const q = queues[username];
  if (q && q.cycle === cycle && q.cursor < q.ids.length) return q;
  const ids = await buildQueue();
  if (!ids.length) throw new Error("library is empty");
  return (queues[username] = { cycle, ids, cursor: 0 });
}

// Next album for a given cycle: the next queue id that hasn't been seen and
// still exists. Exhausting the queue returns no album — the cycle is over.
async function pickAlbum(username, cycle, seen) {
  const q = await queueFor(username, cycle);
  while (q.cursor < q.ids.length) {
    const id = q.ids[q.cursor++];
    if (seen.has(id)) continue;
    try {
      const album = (await subsonic("getAlbum", { id })).album;
      if (album) return { cycle, album };
    } catch {
      // Gone from the library: skip it; the cursor already moved past it.
    }
  }
  aotd.queues[username] = null;
  return { cycle: cycle + 1, album: null };
}

// The cycle to pick for, and that cycle's already-shown ids.
function cycleState(history) {
  const cycle = history.at(-1)?.cycle ?? 0;
  const seen = new Set(history.filter((h) => h.cycle === cycle).map((h) => h.album.id));
  return { cycle, seen };
}

// Pick for the current cycle; if its queue is used up, pick for the next one
// (nothing shown there yet, so everything is a candidate). Two attempts at
// most: a fresh cycle's queue is only empty when the library is.
async function pickAlbumFrom(username, history) {
  const { cycle, seen } = cycleState(history);
  const pick = await pickAlbum(username, cycle, seen);
  if (pick.album) return pick;
  return pickAlbum(username, pick.cycle, new Set());
}

// One pick at a time per user, so two devices opening Home together agree.
const aotdPending = new Map();
function albumOfTheDay(username, date) {
  const history = (aotd[username] ??= []);
  if (history.at(-1)?.date === date) return Promise.resolve(history.at(-1));
  if (!aotdPending.has(username)) {
    aotdPending.set(
      username,
      pickAlbumFrom(username, history)
        .then(({ cycle, album }) => {
          if (!album) throw new Error("library is empty");
          const entry = { date, cycle, album };
          // A pick that starts a new cycle drops the previous cycles' entries, so
          // the stored history (and the /aotd page) is the current pass only.
          const prevCycle = history.at(-1)?.cycle;
          if (prevCycle !== undefined && prevCycle !== cycle) {
            history.splice(0, history.length, ...history.filter((h) => h.cycle === cycle));
          }
          history.push(entry);
          saveAotd();
          return entry;
        })
        .finally(() => aotdPending.delete(username)),
    );
  }
  return aotdPending.get(username);
}

// Skip is account-local, not per device: the album is dismissed for that user
// and date, so Home agrees on every device and after a reload. A dismissal is
// deliberately NOT a pick — it never enters the history (so it isn't "seen",
// can't be repeated or counted, and the /aotd page keeps showing real albums).
// Dismissals expire by date key, and earlier ones are dropped on each write.
function dismissAlbumOfTheDay(username, date) {
  const mine = (aotd.dismissed ??= {})[username] ??= {};
  for (const d of Object.keys(mine)) if (d < date) delete mine[d];
  mine[date] = true;
  saveAotd();
  return { dismissed: true };
}

function isDismissed(username, date) {
  return aotd.dismissed?.[username]?.[date] === true;
}

// Reroll: drop today's pick and draw another. The discarded album is NOT kept
// as the album of the day and not counted as seen, so it can come up again on a
// later day. The new pick is always a different album: it comes off the shared
// shuffled queue, and every id already spent this cycle is skipped by pickAlbum.
async function rerollAlbumOfTheDay(username, date) {
  const history = (aotd[username] ??= []);
  while (history.length && history.at(-1).date === date) history.pop();
  saveAotd();
  return albumOfTheDay(username, date);
}

function saveAotd() {
  writeFileSync(`${AOTD_FILE}.tmp`, JSON.stringify(aotd));
  renameSync(`${AOTD_FILE}.tmp`, AOTD_FILE);
}

// ── Scrobbles ───────────────────────────────────────────────────────────
// The app's own scrobbler (replaces Last.fm): rows in ClickHouse
// music.scrobbles (ts DateTime, artist, album, track, mbid, username), all
// lowercase to match the library's tags. Every read is scoped to one username. Talks to ClickHouse's HTTP interface — no client lib.
const CLICKHOUSE_URL = process.env.CLICKHOUSE_URL;
const CLICKHOUSE_AUTH =
  "Basic " + Buffer.from(`${process.env.CLICKHOUSE_USER || "default"}:${process.env.CLICKHOUSE_PASSWORD || ""}`).toString("base64");

// params are bound server-side as ClickHouse query parameters ({name:Type} in
// the SQL), so user/LLM input never gets spliced into the query text.
async function clickhouse(sql, body, params = {}) {
  const qs = new URLSearchParams({ query: sql });
  for (const [k, v] of Object.entries(params)) qs.set(`param_${k}`, String(v));
  const res = await fetch(`${CLICKHOUSE_URL}/?${qs}`, {
    method: "POST",
    headers: { Authorization: CLICKHOUSE_AUTH },
    body,
  });
  if (!res.ok) throw new Error(`ClickHouse ${res.status}: ${await res.text()}`);
  return res.text();
}

// Play counts grouped by artist / album / track / year, optionally narrowed to
// one year and/or one artist. Shared by GET /scrobbles/stats (Stats page) and
// the scrobble_stats LLM tool — fixed SQL shapes, never model-written SQL.
const STATS_GROUPS = {
  artist: "artist",
  album: "artist, album",
  track: "artist, track",
  year: "toYear(ts) AS year",
  month: "toMonth(ts) AS month",
};
const CHRONOLOGICAL = ["year", "month"];

async function scrobbleStats({ by = "artist", year, artist, limit = 20 } = {}, username) {
  const group = STATS_GROUPS[by];
  if (!group) throw Object.assign(new Error(`by must be one of: ${Object.keys(STATS_GROUPS).join(", ")}`), { status: 400 });
  const where = ["username = {username:String}"];
  const params = { username };
  if (year) {
    where.push("toYear(ts) = {year:UInt16}");
    params.year = parseInt(year, 10);
  }
  if (artist) {
    where.push("artist = {artist:String}");
    params.artist = String(artist).toLowerCase();
  }
  const n = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 200);
  const sql =
    `SELECT ${group}, toUInt32(count()) AS plays FROM music.scrobbles` +
    ` WHERE ${where.join(" AND ")}` +
    ` GROUP BY ${CHRONOLOGICAL.includes(by) ? by : group}` +
    ` ORDER BY ${CHRONOLOGICAL.includes(by) ? by : "plays DESC"} LIMIT ${n} FORMAT JSON`;
  return JSON.parse(await clickhouse(sql, undefined, params)).data;
}

const TOOLS = [
  {
    name: "search_music",
    description: "Search the music library's artists, albums and songs by free-text query.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "Free-text search, e.g. an artist and/or song title" } },
      required: ["query"],
    },
  },
  {
    name: "show_songs",
    description:
      "Show a specific set of songs to the user. Call this once, after searching, passing only the ids of songs " +
      "that actually answer the request — search returns loose matches by other artists, and those must be left " +
      "out. The app displays exactly the songs you list here and nothing else.",
    input_schema: {
      type: "object",
      properties: {
        ids: {
          type: "array",
          items: { type: "string" },
          description: "Song ids taken from search results, in the order they should be displayed",
        },
      },
      required: ["ids"],
    },
  },
  {
    name: "scrobble_stats",
    description:
      "Query the user's own listening history (every track they have played, with a timestamp). Returns play " +
      "counts grouped by artist, album, track, year or month (1-12), most-played first (year/month: chronological). Optionally " +
      "narrow to one calendar year and/or one artist. Names are stored lowercase. Use this for any question about " +
      "what the user has listened to, how often, or when.",
    input_schema: {
      type: "object",
      properties: {
        by: { type: "string", enum: ["artist", "album", "track", "year", "month"], description: "What to group plays by" },
        year: { type: "integer", description: "Only count plays from this calendar year" },
        artist: { type: "string", description: "Only count plays of this artist (exact name)" },
        limit: { type: "integer", description: "Max rows to return (default 20, max 200)" },
      },
      required: ["by"],
    },
  },
  ...(DISCOGS_TOKEN
    ? [
        {
          name: "discogs_rating",
          description:
            "Get an album's Discogs community rating (average out of 5, vote count). Only call this when the user " +
            "asks about ratings or reviews. Returns the stored value if this album was fetched before.",
          input_schema: {
            type: "object",
            properties: {
              artist: { type: "string", description: "Album artist" },
              album: { type: "string", description: "Album title" },
            },
            required: ["artist", "album"],
          },
        },
      ]
    : []),
];

const SYSTEM_PROMPT =
  "You are a music library search assistant. Use the search_music tool to find what the user is asking " +
  "about (songs, albums, artists) — call it as many times as needed to cover the request. Search matches " +
  "loosely, so results routinely include songs by other artists that do not answer the request. When you " +
  "have searched enough, call show_songs with the ids of only the songs that genuinely answer it; the app " +
  "displays exactly that list. Then reply with a brief, one or two sentence summary. Do not list every " +
  "track in your reply, and make sure any count you state matches the number of ids you passed to show_songs. " +
  "For questions about the user's listening history (most played, when, how often), use scrobble_stats and answer " +
  "from its results; there you may name the top entries and their play counts in your reply. " +
  "Write plain prose — no markdown, no bold, no bullet points.";

// One extra turn over the old 4: searching, then show_songs, then the summary.
const MAX_TURNS = 5;

// Anthropic's block format is the internal shape; OpenAI-compatible endpoints
// are translated on the way in and out so runChat stays provider-agnostic.
async function callModel(messages, provider) {
  if (provider.kind === "anthropic") {
    return anthropic.messages.create({
      model: provider.model,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      tools: TOOLS,
      messages,
    });
  }

  const oaMessages = [{ role: "system", content: SYSTEM_PROMPT }];
  for (const m of messages) {
    if (typeof m.content === "string") {
      oaMessages.push({ role: m.role, content: m.content });
    } else if (m.role === "assistant") {
      const text = m.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      const toolCalls = m.content
        .filter((b) => b.type === "tool_use")
        .map((b) => ({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input) } }));
      oaMessages.push({
        role: "assistant",
        content: text || null,
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      });
    } else {
      // a user turn carrying tool_result blocks becomes one "tool" message each
      for (const b of m.content) {
        oaMessages.push({ role: "tool", tool_call_id: b.tool_use_id, content: b.content });
      }
    }
  }

  const baseUrl = provider.baseUrl || "https://api.openai.com/v1";
  const apiKey = process.env[provider.apiKeyEnv || "OPENAI_API_KEY"];
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: provider.model,
      // ponytail: max_tokens, not max_completion_tokens — the older name is the
      // one every OpenAI-compatible clone accepts. Switch if you only target OpenAI.
      max_tokens: 1024,
      messages: oaMessages,
      tools: TOOLS.map((t) => ({
        type: "function",
        function: { name: t.name, description: t.description, parameters: t.input_schema },
      })),
    }),
  });
  if (!res.ok) throw new Error(`LLM API ${res.status}: ${await res.text()}`);

  const msg = (await res.json()).choices[0].message;
  const content = [];
  if (msg.content) content.push({ type: "text", text: msg.content });
  for (const c of msg.tool_calls ?? []) {
    content.push({ type: "tool_use", id: c.id, name: c.function.name, input: JSON.parse(c.function.arguments) });
  }
  return { content };
}

async function runChat(message, provider, username) {
  const messages = [{ role: "user", content: message }];
  const found = { songs: new Map(), albums: new Map(), artists: new Map() };
  // ids the model picked via show_songs; null means it never called it
  let shown = null;

  // Search results are loose matches — show what the model selected, and only
  // fall back to everything found if it never made a selection.
  const result = (reply) => ({
    reply,
    songs: shown ? shown.map((id) => found.songs.get(id)).filter(Boolean) : [...found.songs.values()],
    albums: [...found.albums.values()],
    artists: [...found.artists.values()],
  });

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const response = await callModel(messages, provider);

    const toolUses = response.content.filter((b) => b.type === "tool_use");
    if (toolUses.length === 0) {
      return result(response.content.filter((b) => b.type === "text").map((b) => b.text).join("\n"));
    }

    messages.push({ role: "assistant", content: response.content });

    const toolResults = [];
    for (const use of toolUses) {
      if (use.name === "show_songs") {
        shown = [].concat(use.input?.ids ?? []).map(String);
        const kept = shown.filter((id) => found.songs.has(id)).length;
        toolResults.push({
          type: "tool_result",
          tool_use_id: use.id,
          content: `Showing ${kept} song(s).${kept < shown.length ? " Some ids were not in the search results and were dropped." : ""}`,
        });
        continue;
      }
      if (use.name === "scrobble_stats") {
        try {
          const rows = await scrobbleStats(use.input ?? {}, username);
          toolResults.push({ type: "tool_result", tool_use_id: use.id, content: JSON.stringify(rows) });
        } catch (err) {
          toolResults.push({ type: "tool_result", tool_use_id: use.id, content: err.message, is_error: true });
        }
        continue;
      }
      if (use.name === "discogs_rating") {
        try {
          const r = await getRating(use.input.artist, use.input.album);
          toolResults.push({ type: "tool_result", tool_use_id: use.id, content: JSON.stringify(r) });
        } catch (err) {
          toolResults.push({ type: "tool_result", tool_use_id: use.id, content: err.message, is_error: true });
        }
        continue;
      }
      try {
        const r = (await subsonic("search3", { query: use.input.query })).searchResult3 || {};
        for (const s of [].concat(r.song ?? [])) found.songs.set(s.id, s);
        for (const a of [].concat(r.album ?? [])) found.albums.set(a.id, a);
        for (const a of [].concat(r.artist ?? [])) found.artists.set(a.id, a);
        toolResults.push({ type: "tool_result", tool_use_id: use.id, content: JSON.stringify(r) });
      } catch (err) {
        toolResults.push({ type: "tool_result", tool_use_id: use.id, content: err.message, is_error: true });
      }
    }
    messages.push({ role: "user", content: toolResults });
  }

  // ponytail: MAX_TURNS hit — return whatever we found rather than error out.
  return result("Found some results, but stopped after a few search rounds.");
}

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/providers") {
    const list = PROVIDERS.map((p) => ({ id: p.id, label: p.label || p.id }));
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(list));
    return;
  }

  const url = new URL(req.url, "http://localhost");
  const json = (code, body) => res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  // Not 5xx on upstream failures: Cloudflare replaces 502 bodies with its own page, hiding err.message.
  const upstreamError = (err) => {
    console.error(err);
    json(424, { error: err.message });
  };

  let me;
  try {
    me = await whoami(req);
  } catch (err) {
    return upstreamError(err);
  }
  const needsUser = url.pathname === "/chat" || url.pathname.startsWith("/scrobbles") || url.pathname.startsWith("/aotd");
  if (needsUser && !me) return json(401, { error: "login required" });

  if (url.pathname === "/scrobbles/stats" && req.method === "GET") {
    const q = Object.fromEntries(url.searchParams);
    scrobbleStats(q, me.name).then(
      (rows) => json(200, rows),
      (err) => (err.status === 400 ? json(400, { error: err.message }) : upstreamError(err)),
    );
    return;
  }

  if (url.pathname === "/scrobbles") {
    if (req.method === "GET") {
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit"), 10) || 5, 1), 100);
      clickhouse(
        // Lazy materialization (top-N read path) fails on ClickHouse 25.8 here with
        // Code 352 "Block structure mismatch", since the username filter was added.
        `SELECT toUnixTimestamp(ts) AS uts, artist, album, track FROM music.scrobbles WHERE username = {username:String} ORDER BY ts DESC LIMIT ${limit} SETTINGS query_plan_optimize_lazy_materialization = 0 FORMAT JSON`,
        undefined,
        { username: me.name },
      ).then((text) => json(200, JSON.parse(text).data), upstreamError);
      return;
    }
    if (req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        let s;
        try {
          s = JSON.parse(body);
        } catch {
          return json(400, { error: "body must be JSON" });
        }
        const { artist, album = "", track } = s ?? {};
        if (!artist || !track || typeof artist !== "string" || typeof track !== "string" || typeof album !== "string") {
          return json(400, { error: "artist and track are required strings" });
        }
        // Timestamped by the server, not the client.
        const row = {
          ts: Math.floor(Date.now() / 1000),
          artist: artist.toLowerCase(),
          album: album.toLowerCase(),
          track: track.toLowerCase(),
          username: me.name,
        };
        clickhouse("INSERT INTO music.scrobbles FORMAT JSONEachRow", JSON.stringify(row)).then(
          () => json(201, row),
          upstreamError,
        );
      });
      return;
    }
  }

  if (url.pathname === "/aotd" && req.method === "GET") {
    const date = url.searchParams.get("date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) return json(400, { error: "date=YYYY-MM-DD is required" });
    // Skipped for this user on this date: no pick at all, so no queue slot is
    // consumed and no history is written.
    if (isDismissed(me.name, date)) return json(200, { dismissed: true });
    albumOfTheDay(me.name, date).then((e) => json(200, e), upstreamError);
    return;
  }

  if (url.pathname === "/aotd/skip" && req.method === "POST") {
    const date = url.searchParams.get("date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) return json(400, { error: "date=YYYY-MM-DD is required" });
    return json(200, dismissAlbumOfTheDay(me.name, date));
  }

  if (url.pathname === "/aotd/reroll" && req.method === "POST") {
    const date = url.searchParams.get("date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) return json(400, { error: "date=YYYY-MM-DD is required" });
    if (isDismissed(me.name, date)) return json(409, { error: "today's album is skipped" });
    rerollAlbumOfTheDay(me.name, date).then((e) => json(200, e), upstreamError);
    return;
  }

  if (url.pathname === "/aotd/history" && req.method === "GET") {
    return json(200, [...(aotd[me.name] ?? [])].reverse());
  }

  if (url.pathname === "/ratings") {
    if (req.method === "GET") return json(200, ratings);
    if (req.method === "POST") {
      if (!me?.admin) return json(403, { error: "admin only" });
      const artist = url.searchParams.get("artist");
      const album = url.searchParams.get("album");
      if (!artist || !album) return json(400, { error: "artist and album are required" });
      const manual = url.searchParams.get("rating");
      if (manual !== null) { // hand-entered rating: stored like a fetched one, `manual` marks it; Discogs fetches never overwrite it
        const n = Number(manual);
        if (manual === "" || !(n >= 0 && n <= 5)) return json(400, { error: "rating must be a number from 0 to 5" });
        return json(200, saveRating(ratingKey(artist, album), { artist, album, rating: Math.round(n * 100) / 100, votes: 0, releases: [], manual: true, fetchedAt: new Date().toISOString() }));
      }
      getRating(artist, album, url.searchParams.get("force") === "1").then((r) => json(200, r), upstreamError);
      return;
    }
  }

  if (url.pathname === "/style" && req.method === "GET") {
    const artist = url.searchParams.get("artist");
    const album = url.searchParams.get("album");
    if (!artist || !album) return json(400, { error: "artist and album are required" });
    fetchDiscogsStyle(artist, album).then((style) => json(200, { style }), upstreamError);
    return;
  }

  if (req.method !== "POST" || req.url !== "/chat") {
    res.writeHead(404).end();
    return;
  }

  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", async () => {
    try {
      const { message, provider: providerId } = JSON.parse(body);
      if (!message || typeof message !== "string") {
        res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "message is required" }));
        return;
      }
      const provider = providerId ? PROVIDERS.find((p) => p.id === providerId) : PROVIDERS[0];
      if (!provider) {
        res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: `unknown provider "${providerId}"` }));
        return;
      }
      const result = await runChat(message, provider, me.name);
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
    } catch (err) {
      console.error(err);
      res.writeHead(500, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err.message }));
    }
  });
});

server.listen(PORT, () => console.log(`chat-server listening on :${PORT}`));
