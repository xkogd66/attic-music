<template>
  <div class="flex flex-col h-full overflow-hidden">
    <div class="px-4 py-3 border-b border-stone-200 bg-white flex-shrink-0 md:hidden flex items-center gap-2">
      <img src="/logo.png" alt="" class="w-6 h-6" style="border:0" />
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
    </div>
    <div class="flex-1 overflow-y-auto pb-40 md:pb-6">
      <!-- Album of the day: first Home visit of the day, replaces the page until skipped. -->
      <div v-if="aotd" class="min-h-full flex items-center justify-center px-4 py-6 md:px-8">
        <section aria-label="Album of the day" class="w-full max-w-[960px] flex flex-col md:flex-row gap-7 bg-white border border-stone-200 rounded-2xl p-6">
          <div class="w-56 h-56 flex-shrink-0 bg-amber-50 rounded-xl overflow-hidden relative">
            <div class="w-full h-full flex items-center justify-center text-5xl">💿</div>
            <img :src="albumCover(aotd)" :alt="aotd.name" class="absolute inset-0 w-full h-full object-cover" @error="e => onAlbumCoverError(e, aotd)" />
          </div>
          <div class="flex-1 min-w-0 flex flex-col gap-2">
            <div class="text-xs font-medium uppercase tracking-widest text-amber-700">Album of the day · {{ todayLabel }}</div>
            <h1 class="mt-1 font-serif text-4xl font-bold leading-tight">{{ aotd.name }}</h1>
            <div class="text-stone-700">{{ aotd.albumArtist || aotd.artist }}</div>
            <div class="text-sm text-stone-600">{{ aotdMeta }}<AlbumRating :album="aotd" /></div>
            <div class="mt-auto pt-4 flex gap-3">
              <button type="button" class="flex items-center gap-2 h-11 px-5 rounded-full bg-stone-900 text-white text-sm font-semibold" @click="playAotd">
                <Play :size="14" fill="currentColor" />Play album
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
import { getAlbumOfTheDay, today } from '../api/aotd'
import AlbumRating from '../components/AlbumRating.vue'
import { useUiStore } from '../stores/ui'
import { useConfigStore } from '../stores/config'
import { usePlayerStore } from '../stores/player'
import { Sun, Moon, Play } from 'lucide-vue-next'

const ui     = useUiStore()
const config = useConfigStore()
const player = usePlayerStore()

const router = useRouter()

const loading         = ref(true)
const recentArtists   = ref([])
const recentAlbums    = ref([])
const discoverArtists = ref([])
const discoverAlbums  = ref([])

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

// Album of the day: chat-server's pick, shown on the first Home visit of each day, per user and device.
const AOTD_KEY   = `attic-aotd-${config.username}`
const aotd       = ref(null)
// Known synchronously, so the normal Home never draws first while the card is due.
const aotdDue    = ref(localStorage.getItem(AOTD_KEY) !== today())
const todayLabel = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const aotdMeta   = computed(() => aotd.value && [
  aotd.value.year,
  aotd.value.songCount && `${aotd.value.songCount} tracks`,
  aotd.value.genre,
].filter(Boolean).join(' · '))

async function loadAlbumOfTheDay() {
  if (!aotdDue.value) return
  const { album } = await getAlbumOfTheDay()
  aotd.value = album
  localStorage.setItem(AOTD_KEY, today())
}

function skipAotd() {
  aotd.value    = null
  aotdDue.value = false
}

// No sidebar while the card is due or up (desktop; mobile has none).
watch(aotdDue, v => { ui.hideSidebar = v }, { immediate: true })
onUnmounted(() => { ui.hideSidebar = false })

async function playAotd() {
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
