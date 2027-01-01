<template>
  <div class="flex flex-col h-full overflow-hidden">
    <div class="px-4 py-3 border-b border-stone-200 bg-white flex-shrink-0 md:hidden flex items-center gap-2">
      <!-- Tap toggles the logo and the deployed commit SHA. -->
      <button type="button" class="h-6 flex-shrink-0" @click="showVersion = !showVersion">
        <span v-if="showVersion" class="text-xs font-mono text-stone-600">{{ config.version || 'dev' }}</span>
        <img v-else src="/logo.png" alt="attic player" class="w-6 h-6" style="border:0" />
      </button>
      <span class="font-serif text-lg font-semibold">attic music</span>
      <!-- Who is logged in (gonic username); admin gets a suffix. -->
      <span
        class="ml-auto text-xs text-stone-600 truncate max-w-[9rem]"
        :title="config.isAdmin ? `${config.username} (admin)` : config.username"
      >{{ config.username }}<span v-if="config.isAdmin" class="text-stone-600/70"> · admin</span></span>
      <button
        type="button"
        class="p-1 text-stone-600 hover:text-amber-700 transition-colors"
        :title="ui.dark ? 'Light mode' : 'Dark mode'"
        @click="ui.toggleDark()"
      >
        <Sun v-if="ui.dark" :size="18" />
        <Moon v-else :size="18" />
      </button>
      <button
        type="button"
        class="p-1 text-stone-600 hover:text-amber-700 transition-colors"
        title="Sign out"
        @click="logout"
      >
        <LogOut :size="18" />
      </button>
    </div>
    <div class="flex-1 overflow-y-auto pb-40 md:pb-6">
      <!-- Album of the day: shown on every Home visit until today's album has been played on this device. -->
      <div v-if="aotd" class="min-h-full flex items-center justify-center px-4 py-6 md:px-8">
        <section aria-label="Album of the day" class="w-fit max-w-[960px] flex flex-col md:flex-row gap-7 bg-white border border-stone-200 rounded-2xl p-6">
          <div class="w-56 h-56 flex-shrink-0 bg-amber-50 rounded-xl overflow-hidden relative">
            <div class="w-full h-full flex items-center justify-center text-5xl">💿</div>
            <img :src="albumCover(aotd)" :alt="aotd.name" class="absolute inset-0 w-full h-full object-cover" @error="e => onAlbumCoverError(e, aotd)" />
          </div>
          <div class="flex-1 min-w-0 flex flex-col gap-2">
            <div class="text-xs font-medium uppercase tracking-widest text-amber-700">Album of the day · {{ todayLabel }}</div>
            <h1 class="mt-1 font-serif text-4xl font-bold leading-tight">{{ aotd.name }}</h1>
            <div class="text-stone-700">{{ aotd.albumArtist || aotd.artist }}</div>
            <div class="text-sm text-stone-600">{{ aotdMeta }}<AlbumRating :album="aotd" /></div>
            <div class="mt-auto pt-4 flex flex-wrap gap-3">
              <button type="button" class="flex items-center gap-2 h-11 px-5 rounded-full bg-stone-900 text-white text-sm font-semibold" @click="playAotd">
                <Play :size="14" fill="currentColor" />Play album
              </button>
              <button
                type="button"
                class="flex items-center gap-2 h-11 px-5 rounded-full border border-stone-300 bg-white text-sm font-medium disabled:opacity-50"
                :disabled="rerolling"
                title="Already heard it today? Draw a different album"
                @click="rerollAotd"
              >
                <Dices :size="14" />{{ rerolling ? 'Rolling…' : 'Reroll' }}
              </button>
              <button type="button" class="h-11 px-5 rounded-full border border-stone-300 bg-white text-sm font-medium" @click="skipAotd">Skip</button>
            </div>
          </div>
        </section>
      </div>
      <div v-else-if="loading || aotdDue" class="flex items-center justify-center py-24 text-stone-600 text-sm">Loading…</div>
      <template v-else>

        <!-- ══ DESKTOP: carousels ══ -->
        <div class="hidden md:block">

          <!-- Recently Added Artists -->
          <div v-if="recentArtists.length" class="pt-5 mb-6">
            <div class="px-4 text-xs font-medium uppercase tracking-widest text-stone-600 mb-3">Recently Added</div>
            <div class="grid gap-x-3 px-4 overflow-hidden" style="grid-template-columns:repeat(auto-fill,minmax(7.5rem,1fr));grid-template-rows:auto;grid-auto-rows:0">
              <div
                v-for="artist in recentArtists" :key="artist.id"
                class="min-w-0 cursor-pointer"
                @click="goToArtist(artist)"
              >
                <div class="aspect-square bg-stone-100 rounded-full overflow-hidden mb-1.5 relative">
                  <div class="w-full h-full flex items-center justify-center font-serif text-3xl font-semibold text-stone-500 select-none">{{ artist.name[0]?.toUpperCase() }}</div>
                  <img loading="lazy" :src="`/artist-images/avatar?name=${encodeURIComponent(artist.name)}`" :alt="artist.name" class="absolute inset-0 w-full h-full object-cover" @error="e => e.target.style.display='none'" />
                </div>
                <div class="text-xs font-medium truncate leading-tight text-center">{{ artist.name }}</div>
              </div>
            </div>
          </div>

          <!-- Discover Artists -->
          <div v-if="discoverArtists.length" class="mb-6">
            <div class="px-4 text-xs font-medium uppercase tracking-widest text-stone-600 mb-3">Discover Artists</div>
            <div class="grid gap-x-3 px-4 overflow-hidden" style="grid-template-columns:repeat(auto-fill,minmax(7.5rem,1fr));grid-template-rows:auto;grid-auto-rows:0">
              <div
                v-for="artist in discoverArtists" :key="artist.id"
                class="min-w-0 cursor-pointer"
                @click="goToArtist(artist)"
              >
                <div class="aspect-square bg-stone-100 rounded-full overflow-hidden mb-1.5 relative">
                  <div class="w-full h-full flex items-center justify-center font-serif text-3xl font-semibold text-stone-500 select-none">{{ artist.name[0]?.toUpperCase() }}</div>
                  <img loading="lazy" :src="`/artist-images/avatar?name=${encodeURIComponent(artist.name)}`" :alt="artist.name" class="absolute inset-0 w-full h-full object-cover" @error="e => e.target.style.display='none'" />
                </div>
                <div class="text-xs font-medium truncate leading-tight text-center">{{ artist.name }}</div>
              </div>
            </div>
          </div>

          <!-- Discover Albums -->
          <div v-if="discoverAlbums.length" class="mb-6">
            <div class="px-4 text-xs font-medium uppercase tracking-widest text-stone-600 mb-3">Discover Albums</div>
            <div class="grid gap-x-3 px-4 overflow-hidden" style="grid-template-columns:repeat(auto-fill,minmax(7.5rem,1fr));grid-template-rows:auto;grid-auto-rows:0">
              <div
                v-for="album in discoverAlbums" :key="album.id"
                class="min-w-0 cursor-pointer"
                @click="goToAlbum(album)"
              >
                <div class="aspect-square bg-amber-50 rounded-xl overflow-hidden mb-1.5 relative">
                  <div class="w-full h-full flex items-center justify-center text-3xl">💿</div>
                  <img loading="lazy" :src="albumCover(album)" :alt="album.name" class="absolute inset-0 w-full h-full object-cover" @error="e => onAlbumCoverError(e, album)" />
                </div>
                <div class="text-xs font-medium truncate leading-tight">{{ album.name }}</div>
                <div class="text-xs text-stone-600 truncate">{{ album.albumArtist || album.artist }}<AlbumRating :album="album" /></div>
              </div>
            </div>
          </div>

        </div>

        <!-- ══ MOBILE: three static rows of four ══ -->
        <div class="md:hidden">

          <!-- Recently Added Artists -->
          <div v-if="recentArtists.length" class="pt-5 mb-6">
            <div class="px-4 flex items-center justify-between mb-3">
              <span class="text-xs font-medium uppercase tracking-widest text-stone-600">Recently Added Artists</span>
              <RouterLink to="/artists" class="text-xs font-medium text-amber-700">Show all ›</RouterLink>
            </div>
            <div class="px-4 grid grid-cols-4 gap-2">
              <div
                v-for="artist in recentArtists.slice(0, 4)" :key="artist.id"
                class="cursor-pointer"
                @click="goToArtist(artist)"
              >
                <div class="aspect-square bg-stone-100 rounded-full overflow-hidden mb-1.5 relative">
                  <div class="w-full h-full flex items-center justify-center font-serif text-2xl font-semibold text-stone-500 select-none">{{ artist.name[0]?.toUpperCase() }}</div>
                  <img loading="lazy" :src="`/artist-images/avatar?name=${encodeURIComponent(artist.name)}`" :alt="artist.name" class="absolute inset-0 w-full h-full object-cover" @error="e => e.target.style.display='none'" />
                </div>
                <div class="text-xs font-medium truncate leading-tight text-center">{{ artist.name }}</div>
              </div>
            </div>
          </div>

          <!-- Recently Added Albums -->
          <div v-if="recentAlbums.length" class="mb-6">
            <div class="px-4 flex items-center justify-between mb-3">
              <span class="text-xs font-medium uppercase tracking-widest text-stone-600">Recently Added Albums</span>
              <RouterLink to="/albums" class="text-xs font-medium text-amber-700">Show all ›</RouterLink>
            </div>
            <div class="px-4 grid grid-cols-4 gap-2">
              <div
                v-for="album in recentAlbums.slice(0, 4)" :key="album.id"
                class="cursor-pointer"
                @click="goToAlbum(album)"
              >
                <div class="aspect-square bg-amber-50 rounded-xl overflow-hidden mb-1.5 relative">
                  <div class="w-full h-full flex items-center justify-center text-2xl">💿</div>
                  <img loading="lazy" :src="albumCover(album)" :alt="album.name" class="absolute inset-0 w-full h-full object-cover" @error="e => onAlbumCoverError(e, album)" />
                </div>
                <div class="text-xs font-medium truncate leading-tight">{{ album.name }}</div>
                <div class="text-xs text-stone-600 truncate">{{ album.albumArtist || album.artist }}<AlbumRating :album="album" /></div>
              </div>
            </div>
          </div>

          <!-- Discover Albums -->
          <div v-if="discoverAlbums.length" class="mb-6">
            <div class="px-4 flex items-center justify-between mb-3">
              <span class="text-xs font-medium uppercase tracking-widest text-stone-600">Discover Albums</span>
              <RouterLink to="/albums" class="text-xs font-medium text-amber-700">Show all ›</RouterLink>
            </div>
            <div class="px-4 grid grid-cols-4 gap-2">
              <div
                v-for="album in discoverAlbums.slice(0, 4)" :key="album.id"
                class="cursor-pointer"
                @click="goToAlbum(album)"
              >
                <div class="aspect-square bg-amber-50 rounded-xl overflow-hidden mb-1.5 relative">
                  <div class="w-full h-full flex items-center justify-center text-2xl">💿</div>
                  <img loading="lazy" :src="albumCover(album)" :alt="album.name" class="absolute inset-0 w-full h-full object-cover" @error="e => onAlbumCoverError(e, album)" />
                </div>
                <div class="text-xs font-medium truncate leading-tight">{{ album.name }}</div>
                <div class="text-xs text-stone-600 truncate">{{ album.albumArtist || album.artist }}<AlbumRating :album="album" /></div>
              </div>
            </div>
          </div>

        </div>

      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { getNewestAlbums, getRandomAlbums, getAlbum } from '../api/subsonic'
import { albumCover, onAlbumCoverError } from '../api/covers'
import { getAlbumOfTheDay, getAlbumOfTheDayHistory, skipAlbumOfTheDay, rerollAlbumOfTheDay, hasToday, today } from '../api/aotd'
import AlbumRating from '../components/AlbumRating.vue'
import { useUiStore } from '../stores/ui'
import { useConfigStore } from '../stores/config'
import { usePlayerStore } from '../stores/player'
import { Sun, Moon, Play, Dices, LogOut } from 'lucide-vue-next'

const ui     = useUiStore()
const config = useConfigStore()
const player = usePlayerStore()
// Mobile top-bar logo swapped for the commit SHA. Not persisted.
const showVersion = ref(false)

const router = useRouter()

const loading         = ref(true)
const recentArtists   = ref([])
const recentAlbums    = ref([])
const discoverArtists = ref([])
const discoverAlbums  = ref([])

// Same order as SideBar.vue logout: leave the route before flipping loggedIn.
async function logout() {
  player.stop()
  await router.push('/login')
  config.logout()
}

function goToArtist(artist) {
  router.push({ name: 'artist-detail', params: { id: artist.id } })
}

function goToAlbum(album) {
  router.push({ name: 'album-detail', params: { id: album.id } })
}

// First 20 distinct artists of an album list.
function distinctArtists(albums) {
  const seen = new Set()
  const artists = []
  for (const album of albums) {
    if (album.artistId && !seen.has(album.artistId)) {
      seen.add(album.artistId)
      artists.push({ id: album.artistId, name: album.albumArtist || album.artist })
      if (artists.length >= 20) break
    }
  }
  return artists
}

function show({ newestAlbums, randomAlbums }) {
  recentArtists.value   = distinctArtists(newestAlbums)
  discoverArtists.value = distinctArtists(randomAlbums)
  recentAlbums.value    = newestAlbums
  discoverAlbums.value  = randomAlbums
}

// Album of the day: chat-server's pick for today, shown on every Home visit
// unless it's already been played on this device today (this device's record,
// so the card comes back on a new phone/browser) or skipped for this account
// (server-stored, so that holds everywhere). Whether today has a pick at all is
// the server's history talking (not a stored client flag): no entry → pick one.
const aotd       = ref(null)
// Starts true so the normal Home never draws before we know; corrected below.
const aotdDue    = ref(true)
const todayLabel = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const aotdMeta   = computed(() => aotd.value && [
  aotd.value.year,
  aotd.value.songCount && `${aotd.value.songCount} tracks`,
  aotd.value.genre,
].filter(Boolean).join(' · '))

// Played today on this device → stop offering the card until tomorrow.
const playedKey = () => `attic-aotd-played-${config.username}`
function playedToday() {
  try { return localStorage.getItem(playedKey()) === today() } catch { return false }
}

async function loadAlbumOfTheDay() {
  if (playedToday()) {
    aotdDue.value = false
    return
  }
  const history = await getAlbumOfTheDayHistory()
  if (hasToday(history)) {
    aotdDue.value = false
    return
  }
  const today_ = await getAlbumOfTheDay()
  // Skipped already for this account → no card, whether or not this device
  // ever saw one.
  if (today_.dismissed) {
    aotdDue.value = false
    return
  }
  aotd.value = today_.album
}

// Account-local skip: the server records it, every device then agrees, and it
// is not counted as a seen album.
async function skipAotd() {
  aotd.value    = null
  aotdDue.value = false
  try {
    await skipAlbumOfTheDay()
  } catch {
    // Already hidden for this visit; the skip simply won't persist.
  }
}

// Reroll: already heard today's pick? The server drops it (not recorded as the
// album of the day, not marked seen) and draws another, excluding everything
// rerolled away today. The card stays up with the new album.
const rerolling = ref(false)
async function rerollAotd() {
  if (rerolling.value) return
  rerolling.value = true
  const previous = aotd.value
  try {
    const entry = await rerollAlbumOfTheDay()
    aotd.value = entry.album
  } catch {
    // Keep showing what was there rather than an empty card.
    aotd.value = previous
  } finally {
    rerolling.value = false
  }
}

// No sidebar while the card is due or up (desktop; mobile has none).
watch(aotdDue, v => { ui.hideSidebar = v }, { immediate: true })
onUnmounted(() => { ui.hideSidebar = false })

async function playAotd() {
  // Recorded before navigating: coming back to Home today must not re-offer it.
  try { localStorage.setItem(playedKey(), today()) } catch { /* still played */ }
  const { tracks } = await getAlbum(aotd.value.id)
  if (tracks.length) player.playTrack(tracks[0], tracks, 0)
  goToAlbum(aotd.value)
}

// Stale-while-revalidate: draw the last Home payload at once, refresh from gonic behind it.
const CACHE_KEY = 'attic-home'

onMounted(async () => {
  loadAlbumOfTheDay().catch(() => { aotdDue.value = false })
  const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
  if (cached) {
    show(cached)
    loading.value = false
  }
  try {
    const [newestAlbums, randomAlbums] = await Promise.all([
      getNewestAlbums(100),
      getRandomAlbums(20).catch(() => []),
    ])
    const data = { newestAlbums, randomAlbums }
    show(data)
    localStorage.setItem(CACHE_KEY, JSON.stringify(data))
  } finally {
    loading.value = false
  }
})
</script>
