<template>
  <div class="flex flex-col h-full overflow-hidden">

    <!-- ARTISTS GRID -->
    <template v-if="view === 'grid'">

      <!-- ── DESKTOP HEADER (letter nav; genre/year filters are in the sidebar) ── -->
      <div class="hidden md:block border-b border-stone-200 bg-white flex-shrink-0">
        <div class="px-8 pt-7 pb-3">
          <div class="flex items-baseline gap-3 flex-wrap mb-3">
            <h1 class="font-serif text-4xl font-semibold">Artists</h1>
            <span v-if="filterGenre || filterYear" class="text-sm text-stone-600">
              {{ filterGenre || 'All genres' }}<template v-if="filterYear"> · {{ filterYear }}</template>
              <button class="text-amber-700 hover:underline" @click="filters.clear()">Clear</button>
            </span>
          </div>
        </div>
        <div class="px-6 pb-2 flex flex-wrap gap-0.5">
          <button
            v-for="letter in LETTERS" :key="letter"
            type="button" tabindex="-1"
            class="min-w-[1.75rem] h-7 px-1 text-xs font-medium rounded transition-colors select-none"
            :class="expandedGroups[letter] ? 'bg-amber-700 text-white' : 'text-stone-500 hover:text-amber-700 hover:bg-amber-50'"
            @click="toggleAndScroll(letter)"
          >{{ letter }}</button>
        </div>
      </div>

      <!-- ── MOBILE HEADER (search + genre/year as compact dropdowns) ──
           Small screens have no sidebar, and a picker that only shows its own
           value is awkward for a 60-year library, so these are native
           <select>s: one tap, the OS wheel on iOS, searchable keyboard on
           Android. Full-width row of two instead of squeezing them next to
           the search box (the 16px mobile input rule made that row overflow). -->
      <div class="md:hidden border-b border-stone-200 bg-white flex-shrink-0 px-4 py-3">
        <div class="relative">
          <input
            v-model="mobileQuery"
            type="search"
            placeholder="Search artists…"
            class="w-full text-sm px-3 py-2 rounded-lg border border-stone-200 bg-stone-50 placeholder-stone-400 focus:outline-none focus:border-amber-400 transition-colors pr-6"
          />
          <button v-if="mobileQuery" class="absolute right-2 top-1/2 -translate-y-1/2 text-stone-600 text-xs" @click="mobileQuery = ''">✕</button>
        </div>

        <div class="flex items-center gap-2 mt-2">
          <label
            class="relative flex-1 min-w-0 text-xs border rounded transition-colors"
            :class="filterGenre ? 'border-amber-700 text-amber-700 bg-amber-50' : 'border-stone-200 text-stone-600'"
          >
            <span class="pointer-events-none flex items-center justify-between gap-1 px-2 py-1.5 truncate">
              <span class="truncate">{{ filterGenre || 'All genres' }}</span>
              <span aria-hidden="true">▾</span>
            </span>
            <select
              :value="filters.genre || ''"
              aria-label="Filter artists by genre"
              class="absolute inset-0 w-full h-full appearance-none opacity-0 cursor-pointer"
              @change="filters.setGenre($event.target.value)"
            >
              <option value="">All genres</option>
              <option v-for="g in mobileGenres" :key="g" :value="g">{{ g }}</option>
            </select>
          </label>

          <label
            class="relative flex-1 min-w-0 text-xs border rounded transition-colors"
            :class="filterYear ? 'border-amber-700 text-amber-700 bg-amber-50' : 'border-stone-200 text-stone-600'"
          >
            <span class="pointer-events-none flex items-center justify-between gap-1 px-2 py-1.5 truncate">
              <span class="truncate">{{ filterYear || 'All years' }}</span>
              <span aria-hidden="true">▾</span>
            </span>
            <select
              :value="filters.year ?? ''"
              aria-label="Filter artists by year"
              class="absolute inset-0 w-full h-full appearance-none opacity-0 cursor-pointer"
              @change="filters.setYear($event.target.value)"
            >
              <option value="">All years</option>
              <option v-for="y in mobileYears" :key="y" :value="y">{{ y }}</option>
            </select>
          </label>

          <button
            v-if="filterGenre || filterYear"
            class="text-xs text-amber-700 whitespace-nowrap"
            @click="filters.clear()"
          >Clear</button>
        </div>

        <!-- MOBILE SORT -->
        <div class="flex gap-1.5 mt-2">
          <label
            class="relative text-xs border rounded transition-all"
            :class="sort === 'az' ? 'border-amber-700 text-amber-700 bg-amber-50' : 'border-stone-200 text-stone-600'"
          >
            <span class="pointer-events-none flex items-center gap-1 px-2.5 py-1.5">
              {{ letter ? letter.toUpperCase() : 'A–Z' }}<span aria-hidden="true">▾</span>
            </span>
            <select
              v-model="letter"
              aria-label="Filter artists by letter"
              class="absolute inset-0 w-full h-full appearance-none opacity-0 cursor-pointer"
              @change="sort = 'az'"
            >
              <option value="">A–Z</option>
              <option v-for="l in LETTERS" :key="l" :value="l">{{ l.toUpperCase() }}</option>
            </select>
          </label>
          <button
            v-for="s in SORTS.filter(s => s.id !== 'az')" :key="s.id"
            class="text-xs border px-2.5 py-1.5 rounded transition-all"
            :class="sort === s.id ? 'border-amber-700 text-amber-700 bg-amber-50' : 'border-stone-200 text-stone-600'"
            @click="sort = s.id"
          >{{ s.label }}</button>
        </div>
      </div>

      <!-- ── DESKTOP CONTENT ── -->
      <div ref="scrollContainer" class="hidden md:block flex-1 overflow-y-auto px-6 py-4 pb-24">
        <!-- Recently Added -->
        <div v-if="recentArtists.length" class="mb-8">
          <h2 class="font-serif text-xl font-semibold mb-3">Recently Added</h2>
          <div class="flex flex-wrap gap-3 overflow-hidden" :style="recentExpanded ? '' : 'max-height:124px'">
            <div v-for="artist in recentArtists" :key="artist.id" class="flex-none w-24 cursor-pointer group" @click="openArtist(artist)">
              <div class="aspect-square bg-stone-100 rounded-full overflow-hidden mb-2 transition-transform duration-200 group-hover:scale-[1.03] relative">
                <div class="w-full h-full flex items-center justify-center font-serif text-3xl font-semibold text-stone-500 select-none">{{ artist.name[0]?.toUpperCase() }}</div>
                <img :src="`/artist-images/avatar?name=${encodeURIComponent(artist.name)}`" :alt="artist.name" class="absolute inset-0 w-full h-full object-cover" @error="e => e.target.style.display='none'" />
              </div>
              <div class="text-sm font-medium truncate leading-tight">{{ artist.name }}</div>
            </div>
          </div>
          <button v-if="!recentExpanded && recentArtists.length > 10" class="mt-2 text-sm text-amber-700 hover:underline" @click="recentExpanded = true">Show more</button>
        </div>
        <!-- Discover Artists -->
        <div v-if="discoverArtists.length" class="mb-8">
          <h2 class="font-serif text-xl font-semibold mb-3">Discover Artists</h2>
          <div class="flex flex-wrap gap-3 overflow-hidden" :style="discoverExpanded ? '' : 'max-height:124px'">
            <div v-for="artist in discoverArtists" :key="artist.id" class="flex-none w-24 cursor-pointer group" @click="openArtist(artist)">
              <div class="aspect-square bg-stone-100 rounded-full overflow-hidden mb-2 transition-transform duration-200 group-hover:scale-[1.03] relative">
                <div class="w-full h-full flex items-center justify-center font-serif text-3xl font-semibold text-stone-500 select-none">{{ artist.name[0]?.toUpperCase() }}</div>
                <img :src="`/artist-images/avatar?name=${encodeURIComponent(artist.name)}`" :alt="artist.name" class="absolute inset-0 w-full h-full object-cover" @error="e => e.target.style.display='none'" />
              </div>
              <div class="text-sm font-medium truncate leading-tight">{{ artist.name }}</div>
            </div>
          </div>
          <button v-if="!discoverExpanded && discoverArtists.length > 10" class="mt-2 text-sm text-amber-700 hover:underline" @click="discoverExpanded = true">Show more</button>
        </div>
        <div v-if="recentArtists.length || discoverArtists.length" class="border-b border-stone-200 mb-6"></div>
        <div v-if="loading" class="flex items-center justify-center py-24 text-stone-600 text-sm">Loading…</div>
        <!-- A genre/year filter is live (even mid-load, from the sidebar) but
             its genre lists aren't in yet, so say "loading" rather than "no
             match" — the matches may simply still be scanning. -->
        <div v-else-if="(filterGenre || filterYear) && !filters.opts.genres.length && !filters.opts.years.length" class="flex items-center justify-center py-24 text-stone-600 text-sm">Loading filters…</div>
        <div v-else-if="(filterGenre || filterYear) && !filteredArtists.length" class="flex items-center justify-center py-24 text-stone-600 text-sm">No artists match the filter.</div>
        <template v-else>
          <template v-for="group in filteredArtistIndex" :key="group.name">
            <div v-if="expandedGroups[group.name]" :ref="el => setGroupRef(group.name, el)" class="mb-6">
              <div class="font-serif text-xl font-semibold text-amber-700 border-b border-stone-200 pb-1 mb-3">{{ group.name }}</div>
              <div class="grid gap-4" style="grid-template-columns: repeat(auto-fill, minmax(120px, 1fr))">
                <ArtistCard v-for="artist in group.artist" :key="artist.id" :artist="artist" @click="openArtist(artist)" />
              </div>
            </div>
          </template>
        </template>
      </div>

      <!-- ── MOBILE CONTENT ── -->
      <div v-if="isMobile" class="md:hidden flex-1 overflow-y-auto pb-40">
        <div v-if="loading" class="flex items-center justify-center py-24 text-stone-600 text-sm">Loading…</div>
        <template v-else>
          <div v-if="!mobileArtists.length" class="flex items-center justify-center py-24 text-stone-600 text-sm">No artists found</div>
          <div v-else class="px-4 py-4 grid grid-cols-4 gap-2">
            <div v-for="artist in mobileArtists" :key="artist.id" class="cursor-pointer" @click="openArtist(artist)">
              <div class="aspect-square bg-stone-100 rounded-full overflow-hidden mb-1.5 relative">
                <div class="w-full h-full flex items-center justify-center font-serif text-2xl font-semibold text-stone-500 select-none">{{ artist.name[0]?.toUpperCase() }}</div>
                <img
                  :src="`/artist-images/avatar?name=${encodeURIComponent(artist.name)}`"
                  :alt="artist.name"
                  loading="lazy"
                  class="absolute inset-0 w-full h-full object-cover"
                  @error="e => e.target.style.display='none'"
                />
              </div>
              <div class="text-xs font-medium truncate leading-tight text-center">{{ artist.name }}</div>
            </div>
          </div>
        </template>
      </div>

    </template>

    <!-- ARTIST DETAIL -->
    <template v-else-if="view === 'artist'">
      <div class="px-4 md:px-8 py-5 md:py-7 border-b border-stone-200 bg-white flex-shrink-0">
        <div class="flex items-center gap-1.5 text-xs text-stone-600 mb-3">
          <span class="cursor-pointer hover:text-amber-700 transition-colors" @click="router.push({ name: 'artists' })">Artists</span>
          <span class="opacity-40">›</span>
          <span class="cursor-pointer hover:text-amber-700 transition-colors" @click="goToLetter(currentArtistLetter)">{{ currentArtistLetter }}</span>
          <span class="opacity-40">›</span>
          <span>{{ currentArtist.name }}</span>
        </div>
        <div class="flex items-center gap-4">
          <button type="button" class="w-12 h-12 md:w-14 md:h-14 rounded-full overflow-hidden flex-shrink-0 bg-stone-100 relative group/avatar" :class="config.isAdmin && 'cursor-pointer'" :disabled="!config.isAdmin" :title="config.isAdmin ? 'Change artist photo' : ''" @click="openAvatarSearch">
            <img
              v-if="artistDetailImageUrl"
              :src="artistDetailImageUrl"
              :alt="currentArtist.name"
              class="w-full h-full object-cover"
              @error="onArtistDetailImgError"
            />
            <div v-else class="w-full h-full flex items-center justify-center font-serif text-2xl font-semibold text-stone-500 select-none">
              {{ currentArtist.name?.[0]?.toUpperCase() }}
            </div>
            <div v-if="config.isAdmin" class="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover/avatar:opacity-100 transition-opacity">
              <svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" /><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
            </div>
          </button>
          <h1 class="font-serif text-2xl md:text-4xl font-semibold">{{ currentArtist.name }}</h1>
        </div>

      </div>
      <div class="flex-1 overflow-y-auto px-6 py-4 pb-40 md:pb-24">
        <div v-if="loadingArtist" class="flex items-center justify-center py-24 text-stone-600 text-sm">Loading…</div>
        <div v-else>
          <div class="grid gap-3" style="grid-template-columns: repeat(auto-fill, minmax(88px, 1fr))">
            <div
              v-for="album in mainAlbums" :key="album.id"
              class="cursor-pointer group"
              @click="openAlbum(album)"
            >
              <div class="aspect-square bg-amber-50 mb-1 overflow-hidden relative rounded">
                <div class="w-full h-full flex items-center justify-center text-2xl">💿</div>
                <img :src="albumCover(album)" :alt="album.name" class="absolute inset-0 w-full h-full object-cover" @error="e => onAlbumCoverError(e, album)" />
                <div class="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded">
                  <button class="w-7 h-7 rounded-full bg-white flex items-center justify-center text-xs pl-0.5" @click.stop="playAlbum(album)">▶</button>
                </div>
              </div>
              <div class="text-xs font-medium truncate leading-tight">{{ album.name }}</div>
              <div class="text-xs text-stone-600 mt-0.5 truncate">
                {{ [album.year, album.songCount ? album.songCount + ' tracks' : '', album.genre].filter(Boolean).join(' · ') }}
              </div>
              <div class="text-xs mt-0.5 truncate"><AlbumRating :album="album" bare /></div>
            </div>
          </div>

          <!-- Albums this artist only appears on (compilations, tributes, ...) -->
          <div v-if="appearsOnAlbums.length" class="mt-8">
            <div class="text-xs font-medium uppercase tracking-widest text-stone-600 mb-3">also appears on...</div>
            <div class="grid gap-3" style="grid-template-columns: repeat(auto-fill, minmax(88px, 1fr))">
              <div
                v-for="album in appearsOnAlbums" :key="album.id"
                class="min-w-0 cursor-pointer group"
                @click="openAlbum(album)"
              >
                <div class="aspect-square bg-amber-50 rounded-xl overflow-hidden mb-1.5 relative">
                  <div class="w-full h-full flex items-center justify-center text-2xl">💿</div>
                  <img :src="albumCover(album)" :alt="album.name" loading="lazy" class="absolute inset-0 w-full h-full object-cover" @error="e => onAlbumCoverError(e, album)" />
                  <div class="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-xl">
                    <button class="w-7 h-7 rounded-full bg-white flex items-center justify-center text-xs pl-0.5" @click.stop="playAlbum(album)">▶</button>
                  </div>
                </div>
                <div class="text-xs font-medium truncate leading-tight">{{ album.name }}</div>
                <div class="text-xs text-stone-600 mt-0.5 truncate">{{ album.albumArtist || album.artist }}</div>
                <div class="text-xs mt-0.5 truncate"><AlbumRating :album="album" bare /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- Artist photo search modal -->
    <Teleport to="body">
      <div v-if="coverSearchOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" @click.self="closeCoverSearch">
        <div class="bg-white w-full max-w-md shadow-xl rounded-xl flex flex-col max-h-[80vh]">
          <div class="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
            <h3 class="font-serif text-lg font-semibold">Pick an image</h3>
            <button class="text-stone-600 hover:text-stone-900" @click="closeCoverSearch">✕</button>
          </div>
          <div class="px-5 py-4 overflow-y-auto">
            <div v-if="coverSearchLoading && !coverCandidates.length" class="py-10 text-center text-stone-600 text-sm">Searching…</div>
            <div v-else-if="!coverCandidates.length" class="py-10 text-center text-stone-600 text-sm">No images found.</div>
            <div v-else class="grid grid-cols-3 gap-3">
              <button v-for="(c, i) in coverCandidates" :key="i"
                class="relative aspect-square rounded-full overflow-hidden border border-stone-200 hover:border-amber-600 focus:border-amber-600 disabled:opacity-40 transition-colors"
                :disabled="coverSaving"
                @click="chooseAvatar(c)"
              >
                <img :src="c.url" class="absolute inset-0 w-full h-full object-cover" loading="lazy" @error="$event.target.closest('button').style.display='none'" />
                <span class="absolute bottom-0 inset-x-0 bg-black/50 text-white text-[10px] py-0.5 text-center">{{ c.source }}</span>
              </button>
            </div>
          </div>
          <p v-if="coverSaving" class="px-5 pb-2 text-xs text-stone-600 flex items-center gap-2">
            <span class="inline-block w-3 h-3 rounded-full border-2 border-stone-300 border-t-amber-600 animate-spin"></span>Saving…
          </p>
          <p v-if="coverSearchError" class="px-5 pb-2 text-xs text-red-500">{{ coverSearchError }}</p>
          <div class="px-5 py-3 border-t border-stone-100 flex items-center justify-between">
            <label class="text-xs text-stone-500 hover:text-amber-700 cursor-pointer">
              Upload from device
              <input type="file" accept="image/*" class="hidden" :disabled="coverSaving" @change="uploadArtistAvatar" />
            </label>
            <button class="text-xs px-4 py-2 rounded-full border border-stone-200 hover:border-stone-400 transition-colors" @click="closeCoverSearch">{{ coverSaving ? 'Close' : 'Cancel' }}</button>
          </div>
        </div>
      </div>
    </Teleport>

  </div>
</template>

<script setup>
import { ref, reactive, computed, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePlayerStore } from '../stores/player'
import { useFiltersStore } from '../stores/filters'
import { getArtists, getArtist, getAlbum, getNewestAlbums, getArtistGenreMap } from '../api/subsonic'
import { searchArtistImages, albumCover, onAlbumCoverError } from '../api/covers'
import { useCoverSearch } from '../composables/useCoverSearch'
import ArtistCard from '../components/ArtistCard.vue'
import AlbumRating from '../components/AlbumRating.vue'
import { useConfigStore } from '../stores/config'

const route  = useRoute()
const router = useRouter()
const player = usePlayerStore()
const config = useConfigStore()

const LETTERS = ['#', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z']

const view    = ref('grid')
const loading = ref(false)

// The mobile grid renders every artist's avatar. Merely hiding it with CSS on
// desktop still made the browser fetch all of them, so mount it only below md.
const mql      = window.matchMedia('(max-width: 767px)')
const isMobile = ref(mql.matches)
const onMqlChange = e => { isMobile.value = e.matches }
mql.addEventListener('change', onMqlChange)
onUnmounted(() => mql.removeEventListener('change', onMqlChange))

const recentExpanded   = ref(false)
const discoverExpanded = ref(false)

const artistIndex    = ref([])
const expandedGroups = reactive({})
const scrollContainer = ref(null)
const groupRefs = {}

function setGroupRef(name, el) {
  if (el) groupRefs[name] = el
}

const currentArtist           = ref(null)
const currentArtistAlbums     = ref([])
const loadingArtist           = ref(false)
const artistDetailImageUrl    = ref(null)
const currentArtistLetter     = computed(() =>
  artistIndex.value.find(g => g.artist.some(a => a.id === currentArtist.value?.id))?.name
    ?? getArtistLetter(currentArtist.value?.name))

// Discography split — gonic's getArtist returns every album containing the
// artist's songs, including compilations/tributes the artist only appears on.
// Main albums: the album artist IS this artist, listed chronologically.
// "Also appears on": every other album (various artists, other artists, ...).
const mainAlbums = computed(() => {
  const artistId = currentArtist.value?.id
  const name     = (currentArtist.value?.name || '').toLowerCase()
  return currentArtistAlbums.value
    .filter(a => a.artistId ? a.artistId === artistId : (a.artist || '').toLowerCase() === name)
    .sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity) || a.name.localeCompare(b.name))
})

const appearsOnAlbums = computed(() => {
  const artistId = currentArtist.value?.id
  const name     = (currentArtist.value?.name || '').toLowerCase()
  return currentArtistAlbums.value
    .filter(a => a.artistId ? a.artistId !== artistId : (a.artist || '').toLowerCase() !== name)
    .sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity) || a.name.localeCompare(b.name))
})

function getArtistLetter(name) {
  const stripped = name?.replace(/^(the|a|an)\s+/i, '') ?? name
  const first = stripped?.[0]?.toLowerCase()
  return (first && first >= 'a' && first <= 'z') ? first : '#'
}

async function goToLetter(letter) {
  await router.push({ name: 'artists', state: { letter } })
  showLetter(letter)
}

function showLetter(letter) {
  nextTick(() => {
    expandedGroups[letter] = true
    nextTick(() => {
      const el = groupRefs[letter]
      const container = scrollContainer.value
      if (el && container) container.scrollTo({ top: el.offsetTop - 8, behavior: 'smooth' })
    })
  })
}

const recentArtists   = ref([])
const discoverArtists = ref([])
const mobileQuery     = ref('')
// Mobile sort modes. getArtists() has no server-side ordering beyond alphabetical,
// so 'added' and 'random' are ordered here over the full in-memory index.
const SORTS = [
  { id: 'az',     label: 'A–Z'      },
  { id: 'added',  label: 'Added'    },
  { id: 'random', label: 'Discover' },
]
const sort        = ref('az')
const letter      = ref('')   // A–Z dropdown: '' = all, else a LETTERS entry
const addedOrder  = ref([])   // artist ids, newest-album order
const randomOrder = ref({})   // artist id -> sort key, re-rolled when Discover is picked

const addedRank = computed(() => new Map(addedOrder.value.map((id, i) => [id, i])))

watch(sort, (s) => {
  if (s !== 'random') return
  const o = {}
  for (const group of artistIndex.value) for (const a of group.artist) o[a.id] = Math.random()
  randomOrder.value = o
})

// The mobile grid: every artist, filtered by search + genre/year, in the chosen order.
const mobileArtists = computed(() => {
  const q = mobileQuery.value.toLowerCase().trim()
  let list = filteredArtists.value ?? artistIndex.value.flatMap(g => g.artist)
  if (q) list = list.filter(a => a.name.toLowerCase().includes(q))
  if (sort.value === 'added') {
    const rank = addedRank.value
    return [...list].sort((a, b) =>
      (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || a.name.localeCompare(b.name))
  }
  if (sort.value === 'random') {
    const o = randomOrder.value
    return [...list].sort((a, b) => (o[a.id] ?? 0) - (o[b.id] ?? 0))
  }
  if (letter.value) list = list.filter(a => getArtistLetter(a.name) === letter.value)
  return list   // artistIndex is already alphabetical
})

const artistGenreMap    = ref({})  // artistId -> { genres: [], years: [] }
// Shares the genre/year filter with the desktop sidebar dropdowns
// (LibraryFilters.vue) — see src/stores/filters.js.
const filters           = useFiltersStore()
const filterGenre       = computed(() => filters.genre)
const filterYear        = computed(() => filters.year)
// Same lists the sidebar shows — publish() makes them this view's own.
const mobileGenres      = computed(() => filters.opts.genres)
const mobileYears       = computed(() => filters.opts.years)

const distinctGenres = computed(() => {
  const seen = new Set()
  for (const meta of Object.values(artistGenreMap.value)) {
    for (const g of meta.genres) seen.add(g)
  }
  return [...seen].sort()
})

const distinctYears = computed(() => {
  const seen = new Set()
  for (const meta of Object.values(artistGenreMap.value)) {
    for (const y of meta.years) seen.add(y)
  }
  return [...seen].sort((a, b) => Number(b) - Number(a))
})

// Publish our genre/year lists so the sidebar dropdowns can offer them. They
// come from the same all-albums scan that built artistGenreMap, so they cover
// every artist, not just the ones already loaded. Published only once that
// scan is done: until then the year list would be empty and the store drops
// the year filter, which would undo a year pick made from the sidebar.
watch([distinctGenres, distinctYears], ([genres, years]) => {
  if (genres.length || years.length) filters.publish('artists', genres, years)
})

const filteredArtists = computed(() => {
  if (!filterGenre.value && !filterYear.value) return null
  return artistIndex.value.flatMap(g => g.artist).filter(a => {
    const meta = artistGenreMap.value[a.id]
    if (!meta) return false
    if (filterGenre.value && !meta.genres.includes(filterGenre.value)) return false
    if (filterYear.value  && !meta.years.includes(filterYear.value))   return false
    return true
  })
})

const filteredArtistIndex = computed(() => {
  if (!filteredArtists.value) return artistIndex.value
  const ids = new Set(filteredArtists.value.map(a => a.id))
  return artistIndex.value
    .map(g => ({ ...g, artist: g.artist.filter(a => ids.has(a.id)) }))
    .filter(g => g.artist.length)
})

const {
  open: coverSearchOpen, loading: coverSearchLoading, candidates: coverCandidates,
  saving: coverSaving, error: coverSearchError,
  search: searchCovers, close: closeCoverSearch, upload: uploadCover, uploadFromUrl: uploadCoverFromUrl,
} = useCoverSearch()

async function loadArtists() {
  loading.value = true
  try {
    const index = await getArtists()
    for (const group of index) expandedGroups[group.name] = false
    artistIndex.value = index
    const all = index.flatMap(g => g.artist)
    discoverArtists.value = [...all].sort(() => Math.random() - 0.5).slice(0, 20)
  } finally {
    loading.value = false
  }
}

function toggleAndScroll(name) {
  const opening = !expandedGroups[name]
  expandedGroups[name] = opening
  if (opening) {
    nextTick(() => {
      const el = groupRefs[name]
      const container = scrollContainer.value
      if (el && container) {
        container.scrollTo({ top: el.offsetTop - 8, behavior: 'smooth' })
      }
    })
  }
}

function openArtist(artist) {
  router.push({ name: 'artist-detail', params: { id: artist.id } })
}

function onArtistDetailImgError() {
  artistDetailImageUrl.value = null
}

async function uploadArtistAvatar(e) {
  const file = e.target.files[0]
  if (!file || !currentArtist.value) return
  const name = currentArtist.value.name
  await uploadCover(
    `/artist-images/upload-avatar?name=${encodeURIComponent(name)}`,
    file, 'avatar.jpg',
    () => { artistDetailImageUrl.value = `/artist-images/avatar?name=${encodeURIComponent(name)}&t=${Date.now()}` }
  )
  e.target.value = ''
}

// Albums are always shown by Albums.vue; the artist travels along for its breadcrumb.
function openAlbum(album) {
  const { id, name } = currentArtist.value
  router.push({
    name: 'album-detail',
    params: { id: album.id },
    state: { artist: { id, name, letter: currentArtistLetter.value } },
  })
}

async function openAvatarSearch() {
  if (!currentArtist.value) return
  await searchCovers('avatar', add => searchArtistImages(currentArtist.value.name, add))
}

// Save a chosen remote avatar: pull its bytes and re-POST to the sidecar.
async function chooseAvatar(c) {
  if (!currentArtist.value) return
  const name = currentArtist.value.name
  await uploadCoverFromUrl(
    c.url,
    `/artist-images/upload-avatar?name=${encodeURIComponent(name)}`,
    'avatar.jpg',
    () => { artistDetailImageUrl.value = `/artist-images/avatar?name=${encodeURIComponent(name)}&t=${Date.now()}` }
  )
}


async function playAlbum(album) {
  openAlbum(album)
  const { tracks } = await getAlbum(album.id)
  if (tracks.length) player.playTrack(tracks[0], tracks, 0)
}

async function openArtistById(id) {
  currentArtist.value         = artistIndex.value.flatMap(g => g.artist).find(a => a.id === id) ?? { id, name: '' }
  currentArtistAlbums.value   = []
  artistDetailImageUrl.value  = null
  view.value                  = 'artist'
  loadingArtist.value         = true
  try {
    const data = await getArtist(id)
    currentArtist.value        = data.info
    currentArtistAlbums.value  = data.albums
    artistDetailImageUrl.value = `/artist-images/avatar?name=${encodeURIComponent(data.info?.name)}`
  } finally { loadingArtist.value = false }
}

watch(() => route.params.id, (id) => {
  if (id) openArtistById(id)
  else view.value = 'grid'
})

onMounted(async () => {
  filters.setScope('artists')
  if (route.params.id) openArtistById(route.params.id)
  const [, newestAlbums] = await Promise.all([loadArtists(), getNewestAlbums(100)])
  // After the grid is up, so its ~14 paged album requests don't compete with it.
  getArtistGenreMap().then(m => { artistGenreMap.value = m }).catch(() => {}) // filters just stay empty
  const seen = new Set()
  const artists = []
  for (const album of newestAlbums) {
    if (album.artistId && !seen.has(album.artistId)) {
      seen.add(album.artistId)
      artists.push({ id: album.artistId, name: album.albumArtist || album.artist })
    }
  }
  addedOrder.value    = artists.map(a => a.id)
  recentArtists.value = artists.slice(0, 20)
  if (!route.params.id && window.history.state?.letter) showLetter(window.history.state.letter)
})
</script>