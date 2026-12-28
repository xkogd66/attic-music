<template>
  <div class="flex flex-col flex-1 min-h-0 overflow-hidden">

    <!-- ALBUM LIST -->
    <template v-if="!route.params.id">
      <div class="px-4 md:px-6 py-3 md:py-6 border-b border-stone-200 bg-white flex-shrink-0">
        <div class="flex items-baseline gap-3 flex-wrap mb-3">
          <h1 class="font-serif hidden md:block text-3xl font-semibold">Albums</h1>
          <span v-if="filterGenre || filterYear" class="text-sm text-stone-600">
            {{ filterGenre || 'All genres' }}<template v-if="filterYear"> · {{ filterYear }}</template>
          </span>
        </div>
        <div v-if="!currentAlbum" class="flex items-center gap-2 flex-wrap">
          <input
            v-model="albumQuery"
            type="search"
            placeholder="Search albums…"
            class="flex-1 min-w-0 text-sm bg-stone-100 rounded-lg px-3 py-1.5 outline-none focus:ring-1 focus:ring-amber-700 md:hidden"
          />

          <!-- Genre / Year. Desktop: dropdowns in the sidebar (LibraryFilters).
               Small screens: native pickers — one tap, OS wheel on iOS, a
               searchable list on Android. -->
          <template v-if="distinctGenres.length || distinctYears.length">
            <label
              v-if="distinctGenres.length"
              class="relative flex-1 md:flex-none min-w-0 md:w-44 text-xs border rounded transition-colors md:hidden"
              :class="filterGenre ? 'border-amber-700 text-amber-700 bg-amber-50' : 'border-stone-200 text-stone-600'"
            >
              <span class="pointer-events-none flex items-center justify-between gap-1 px-2 py-1.5 truncate">
                <span class="truncate">{{ filterGenre || 'All genres' }}</span>
                <span aria-hidden="true">▾</span>
              </span>
              <select
                :value="filters.genre || ''"
                aria-label="Filter albums by genre"
                class="absolute inset-0 w-full h-full appearance-none opacity-0 cursor-pointer"
                @change="filters.setGenre($event.target.value)"
              >
                <option value="">All genres</option>
                <option v-for="g in distinctGenres" :key="g" :value="g">{{ g }}</option>
              </select>
            </label>

            <label
              v-if="distinctYears.length"
              class="relative flex-1 md:flex-none min-w-0 md:w-24 text-xs border rounded transition-colors md:hidden"
              :class="filterYear ? 'border-amber-700 text-amber-700 bg-amber-50' : 'border-stone-200 text-stone-600'"
            >
              <span class="pointer-events-none flex items-center justify-between gap-1 px-2 py-1.5 truncate">
                <span class="truncate">{{ filterYear || 'All years' }}</span>
                <span aria-hidden="true">▾</span>
              </span>
              <select
                :value="filters.year ?? ''"
                aria-label="Filter albums by year"
                class="absolute inset-0 w-full h-full appearance-none opacity-0 cursor-pointer"
                @change="filters.setYear($event.target.value)"
              >
                <option value="">All years</option>
                <option v-for="y in distinctYears" :key="y" :value="y">{{ y }}</option>
              </select>
            </label>
          </template>

          <button
            v-if="filterGenre || filterYear || albumQuery"
            class="text-xs text-stone-600 hover:text-amber-700 transition-colors md:hidden"
            @click="filters.clear(); albumQuery = ''"
          >Clear</button>
        </div>

        <!-- MOBILE SORT -->
        <div class="md:hidden flex gap-1.5 mt-2">
          <button
            v-for="s in SORTS" :key="s.id"
            class="text-xs border px-2.5 py-1.5 rounded transition-all"
            :class="sort === s.id ? 'border-amber-700 text-amber-700 bg-amber-50' : 'border-stone-200 text-stone-600'"
            @click="sort = s.id"
          >{{ s.label }}</button>
          <button
            class="text-xs border px-2.5 py-1.5 rounded transition-all border-stone-200 text-stone-600"
            @click="router.push('/aotd')"
          >aotd</button>
        </div>
      </div>
      <div class="flex-1 min-h-0 overflow-y-auto pb-40 md:pb-24">

        <!-- RECENTLY ADDED CAROUSEL (desktop) -->
        <div v-if="recentAlbums.length" class="hidden md:block px-4 pt-5 pb-4 border-b border-stone-100">
          <div class="text-xs font-medium uppercase tracking-widest text-stone-600 mb-3">Recently Added</div>
          <div class="relative">
            <button
              v-if="canScrollLeft"
              class="hidden md:flex absolute left-0 top-1/2 -translate-y-1/2 -translate-x-2 z-10 w-7 h-7 rounded-full bg-white shadow-md border border-stone-200 items-center justify-center text-stone-500 hover:text-amber-700 transition-colors"
              @click="scrollCarousel(-1)"
            >‹</button>
            <div ref="carousel" class="w-full flex gap-3 md:gap-4 overflow-x-auto scroll-smooth" style="scrollbar-width:none;-ms-overflow-style:none" @scroll="onCarouselScroll">
              <div
                v-for="album in recentAlbums" :key="album.id"
                class="flex-shrink-0 cursor-pointer group [width:28%] md:w-[100px]"
                @click="openAlbum(album)"
              >
                <div class="aspect-square bg-amber-50 mb-1.5 overflow-hidden relative rounded-lg">
                  <div class="w-full h-full flex items-center justify-center text-3xl">💿</div>
                  <img :src="albumCover(album)" :alt="album.name" class="absolute inset-0 w-full h-full object-cover" @error="e => onAlbumCoverError(e, album)" />
                  <div class="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-lg">
                    <button class="w-8 h-8 rounded-full bg-white flex items-center justify-center text-sm pl-0.5" @click.stop="playAlbum(album)">▶</button>
                  </div>
                </div>
                <div class="text-xs font-medium truncate leading-tight">{{ album.name }}</div>
                <div class="text-xs text-stone-600 truncate mt-0.5">{{ album.artist }}<AlbumRating :album="album" /></div>
              </div>
            </div>
            <button
              v-if="canScrollRight"
              class="hidden md:flex absolute right-0 top-1/2 -translate-y-1/2 translate-x-2 z-10 w-7 h-7 rounded-full bg-white shadow-md border border-stone-200 items-center justify-center text-stone-500 hover:text-amber-700 transition-colors"
              @click="scrollCarousel(1)"
            >›</button>
          </div>
        </div>

        <!-- DISCOVER (desktop) -->
        <div v-if="discoverAlbums.length" class="hidden md:block px-4 pt-5 pb-4 border-b border-stone-100">
          <div class="text-xs font-medium uppercase tracking-widest text-stone-600 mb-3">Discover</div>
          <div class="grid gap-x-3 md:gap-x-4 overflow-hidden" style="grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); grid-template-rows: auto; grid-auto-rows: 0">
            <div
              v-for="album in discoverAlbums" :key="album.id"
              class="min-w-0 cursor-pointer group"
              @click="openAlbum(album)"
            >
              <div class="aspect-square bg-amber-50 mb-1.5 overflow-hidden relative rounded-lg">
                <div class="w-full h-full flex items-center justify-center text-3xl">💿</div>
                <img :src="albumCover(album)" :alt="album.name" class="absolute inset-0 w-full h-full object-cover" @error="e => onAlbumCoverError(e, album)" />
                <div class="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-lg">
                  <button class="w-8 h-8 rounded-full bg-white flex items-center justify-center text-sm pl-0.5" @click.stop="playAlbum(album)">▶</button>
                </div>
              </div>
              <div class="text-xs font-medium truncate leading-tight">{{ album.name }}</div>
              <div class="text-xs text-stone-600 truncate mt-0.5">{{ album.albumArtist || album.artist }}<AlbumRating :album="album" /></div>
            </div>
          </div>
        </div>

        <!-- ALL ALBUMS GRID — mobile shows 4 up, desktop keeps its auto-fill grid -->
        <div class="px-4 py-4">
          <div v-if="loadingMore && !albums.length" class="flex items-center justify-center py-24 text-stone-600 text-sm">Loading…</div>
          <div v-else-if="loadError && !albums.length" class="flex items-center justify-center py-24 text-stone-600 text-sm">Couldn't load albums.</div>
          <div v-else-if="!albums.length" class="flex flex-col items-center justify-center py-24 text-stone-600 gap-2">
            <span class="text-4xl">💿</span>
            <span class="font-serif text-lg">No albums found</span>
          </div>
          <div v-else-if="!filteredAlbums.length && (filterGenre || filterYear) && !distinctGenres.length && !distinctYears.length" class="flex items-center justify-center py-24 text-stone-600 text-sm">Loading filters…</div>
          <div v-else-if="!filteredAlbums.length" class="flex items-center justify-center py-24 text-stone-600 text-sm">No albums match the filter.</div>
          <div v-else class="grid gap-2 md:gap-4 grid-cols-4 md:[grid-template-columns:repeat(auto-fill,minmax(100px,1fr))]">
            <div
              v-for="album in filteredAlbums" :key="album.id"
              class="cursor-pointer group"
              @click="openAlbum(album)"
            >
              <div class="aspect-square bg-amber-50 mb-1.5 overflow-hidden relative rounded-lg">
                <div class="w-full h-full flex items-center justify-center text-3xl">💿</div>
                <img :src="albumCover(album)" :alt="album.name" class="absolute inset-0 w-full h-full object-cover" @error="e => onAlbumCoverError(e, album)" />
                <div class="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-lg">
                  <button
                    class="w-9 h-9 rounded-full bg-white flex items-center justify-center text-sm pl-0.5"
                    @click.stop="playAlbum(album)"
                  >▶</button>
                </div>
              </div>
              <div class="text-xs font-medium truncate leading-tight">{{ album.name }}</div>
              <div class="text-xs text-stone-600 truncate mt-0.5">
                <button class="text-stone-600 hover:text-amber-700" @click.stop="openArtistByName(album.artist, $event)">{{ album.artist }}</button><AlbumRating :album="album" />
              </div>
            </div>
          </div>
          <div ref="sentinel" class="h-8"></div>
          <div v-if="loadingMore && albums.length" class="flex items-center justify-center py-4 text-stone-600 text-sm">Loading…</div>
        </div>


      </div>
    </template>

    <!-- ALBUM DETAIL -->
    <template v-else>
      <div class="px-6 py-6 border-b border-stone-200 bg-white flex-shrink-0">
        <div class="flex items-center gap-1.5 text-xs text-stone-600 mb-1">
          <template v-if="fromArtist">
            <span class="cursor-pointer hover:text-amber-700 transition-colors" @click="router.push({ name: 'artists' })">Artists</span>
            <span class="opacity-40">›</span>
            <span class="cursor-pointer hover:text-amber-700 transition-colors" @click="router.push({ name: 'artists', state: { letter: fromArtist.letter } })">{{ fromArtist.letter }}</span>
            <span class="opacity-40">›</span>
            <span class="cursor-pointer hover:text-amber-700 transition-colors" @click="router.push({ name: 'artist-detail', params: { id: fromArtist.id } })">{{ fromArtist.name }}</span>
          </template>
          <span v-else class="cursor-pointer hover:text-amber-700 transition-colors" @click="closeAlbum">Albums</span>
          <span class="opacity-40">›</span>
          <span class="truncate">{{ displayTitle }}</span>
        </div>
        <div class="flex items-center gap-2">
          <h1 class="font-serif text-3xl font-semibold">{{ displayTitle }}</h1>
          <div class="flex items-center gap-2">
            <button v-if="config.isAdmin" class="flex-shrink-0 inline-flex items-center gap-1 border border-stone-300 text-stone-600 text-xs px-2.5 py-1 rounded-full hover:border-amber-700 hover:text-amber-700 hover:bg-amber-50 transition-colors" title="Edit album tags" @click="openTagEditor">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536M9 13l6.586-6.586a2 2 0 012.828 2.828L11.828 15.828a2 2 0 01-1.414.586H9v-2a2 2 0 01.586-1.414z" /></svg>
              Edit
            </button>
            <button
              v-if="config.isAdmin && albumPath"
              class="flex-shrink-0 inline-flex items-center gap-1 border border-stone-300 text-stone-600 text-xs px-2.5 py-1 rounded-full hover:border-amber-700 hover:text-amber-700 hover:bg-amber-50 transition-colors"
              title="Show file location"
              @click="showLocation = !showLocation"
            >
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" /></svg>
              Location
            </button>
          </div>
        </div>
      </div>
      <div class="flex-1 min-h-0 overflow-y-auto px-4 py-4 pb-40 md:pb-24">
        <div v-if="loading" class="flex items-center justify-center py-24 text-stone-600 text-sm">Loading…</div>
        <div v-else-if="!currentAlbum" class="flex items-center justify-center py-24 text-stone-600 text-sm">Couldn't load this album.</div>
        <div v-else>
          <div class="flex gap-4 mb-4">
            <div class="w-28 h-28 flex-shrink-0 bg-amber-50 overflow-hidden rounded-lg shadow-md relative group/cover">
              <div class="w-full h-full flex items-center justify-center text-4xl">💿</div>
              <img v-if="albumDetailCoverSrc && albumDetailCoverState !== 'failed'"
                :src="albumDetailCoverSrc"
                :alt="currentAlbum.name"
                class="absolute inset-0 w-full h-full object-cover"
                @error="onAlbumDetailCoverError"
              />
              <button
                v-if="config.isAdmin"
                class="absolute inset-0 flex flex-col items-center justify-center cursor-pointer gap-1"
                :class="albumDetailCoverState === 'failed' ? '' : 'bg-black/40 opacity-0 group-hover/cover:opacity-100 transition-opacity'"
                title="Change album cover"
                @click="openCoverSearch"
              >
                <span v-if="albumDetailCoverState === 'failed'" class="text-xs text-stone-600 font-medium">Add cover</span>
                <svg v-else class="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" /><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
              </button>
            </div>
            <div class="flex-1 overflow-hidden flex flex-col gap-1 text-sm text-stone-600">
              <div class="truncate">
                <button class="hover:text-amber-700 transition-colors" @click="openArtistByName(displayArtist, $event)">{{ displayArtist }}</button>
              </div>
              <div v-if="displayYear">{{ displayYear }}</div>
              <div v-if="displayGenre">{{ displayGenre }}</div>
              <AlbumRating :album="currentAlbum" full />
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2 mb-6">
            <button class="bg-stone-900 text-white text-xs font-medium px-4 py-2 rounded-full hover:bg-amber-700 transition-colors" @click="playAlbumTracks">▶ Play</button>
            <button class="border border-stone-200 text-xs px-4 py-2 rounded-full hover:border-amber-700 hover:text-amber-700 transition-colors" @click="queueAlbumTracks">+ Queue</button>
            <button class="border border-stone-200 text-xs px-4 py-2 rounded-full hover:border-amber-700 hover:text-amber-700 transition-colors" title="Download selected tracks, or the whole album, as a zip" @click="downloadAlbumOrSelected"><svg class="w-3.5 h-3.5 inline-block -mt-0.5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M12 4v12m0 0l-4-4m4 4l4-4" /></svg>{{ selectedIds.length ? `Download (${selectedIds.length})` : 'Download' }}</button>
            <AlbumRating v-if="config.isAdmin" :album="currentAlbum" fix :save-genre="saveFetchedGenre" />
          </div>

          <div v-if="showLocation && albumPath" class="mb-6 px-4 py-3 bg-stone-100 rounded-lg border border-stone-200 flex flex-col gap-1.5 animate-in fade-in slide-in-from-top-2 duration-200">
            <div class="flex items-center justify-between">
              <span class="text-[10px] uppercase tracking-widest text-stone-600 font-semibold">On-disk location</span>
              <button class="text-[10px] text-amber-700 hover:underline" @click="showLocation = false">Close</button>
            </div>
            <code class="text-xs text-stone-600 break-all select-all font-mono bg-white p-2 rounded border border-stone-200">{{ albumPath }}</code>
          </div>

          <div class="grid gap-2 text-xs uppercase tracking-widest text-stone-600 px-3 pb-2 border-b border-stone-200 mb-1"
            style="grid-template-columns: 28px 1fr 44px 56px">
            <span class="text-center">#</span><span>Title</span><span>Time</span><span></span>
          </div>
          <TrackItem
            v-for="(track, i) in albumTracks" :key="track.id"
            :track="track"
            :index="i"
            :editable="config.isAdmin"
            @play="player.playTrack(track, albumTracks, i)"
            @queue="player.addToQueue(track)"
            @edit="openTrackEditor"
            selectable
            :selected="selectedIds.includes(track.id)"
            @select="toggleSelected(track.id)"
          />
        </div>
      </div>
    </template>

    <!-- Tag edit modal -->
    <Teleport to="body">
      <div v-if="editTagsOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50" @click.self="closeTagEditor">
        <div class="bg-white w-full max-w-sm mx-4 shadow-xl">
          <div class="px-6 py-4 border-b border-stone-200">
            <h2 class="font-serif text-lg font-semibold">Edit Album Tags</h2>
          </div>
          <div class="px-6 py-5 space-y-4">
            <div>
              <label class="block text-xs uppercase tracking-widest text-stone-600 mb-1.5">Title</label>
              <input v-model="tagEdits.title" class="w-full border-b border-stone-300 py-1 text-sm bg-transparent outline-none focus:border-amber-700 transition-colors" placeholder="Album title…" />
            </div>
            <div>
              <label class="block text-xs uppercase tracking-widest text-stone-600 mb-1.5">Artist</label>
              <input v-model="tagEdits.artist" class="w-full border-b border-stone-300 py-1 text-sm bg-transparent outline-none focus:border-amber-700 transition-colors" placeholder="Artist…" />
            </div>
            <div>
              <label class="block text-xs uppercase tracking-widest text-stone-600 mb-1.5">Album Artist</label>
              <input v-model="tagEdits.albumArtist" class="w-full border-b border-stone-300 py-1 text-sm bg-transparent outline-none focus:border-amber-700 transition-colors" placeholder="Album artist…" />
            </div>
            <div>
              <label class="block text-xs uppercase tracking-widest text-stone-600 mb-1.5">Year</label>
              <input v-model="tagEdits.year" type="text" inputmode="numeric" maxlength="4" class="w-full border-b border-stone-300 py-1 text-sm bg-transparent outline-none focus:border-amber-700 transition-colors" placeholder="e.g. 1994" />
            </div>
            <div class="relative">
              <label class="block text-xs uppercase tracking-widest text-stone-600 mb-1.5">Genre</label>
              <input v-model="tagEdits.genre"
                class="w-full border-b border-stone-300 py-1 text-sm bg-transparent outline-none focus:border-amber-700 transition-colors"
                placeholder="Genre…"
                @focus="showTagGenreList = true"
                @input="showTagGenreList = true"
                @keydown.escape="showTagGenreList = false"
              />
              <div v-if="showTagGenreList && filteredTagGenreList.length" class="absolute top-full left-0 mt-1 bg-white border border-stone-200 shadow-lg z-20 w-full max-h-40 overflow-y-auto">
                <button v-for="g in filteredTagGenreList" :key="g"
                  class="block w-full text-left px-3 py-1.5 text-xs text-stone-600 hover:bg-amber-50 hover:text-amber-700"
                  @mousedown.prevent="tagEdits.genre = g; showTagGenreList = false">{{ g }}</button>
              </div>
            </div>
            <div>
              <label class="block text-xs uppercase tracking-widest text-stone-600 mb-1.5">Rating (0–5)</label>
              <input v-model="tagEdits.rating" type="text" inputmode="decimal" maxlength="4" class="w-full border-b border-stone-300 py-1 text-sm bg-transparent outline-none focus:border-amber-700 transition-colors" placeholder="e.g. 4.2" />
            </div>
          </div>
          <div class="px-6 py-4 border-t border-stone-200 flex justify-end items-center gap-3">
            <span v-if="tagSaveError" class="text-xs text-red-500 mr-auto">{{ tagSaveError }}</span>
            <button class="text-sm text-stone-600 hover:text-stone-800 transition-colors disabled:opacity-50" :disabled="tagSaving" @click="closeTagEditor">Cancel</button>
            <button class="bg-stone-900 text-white text-sm px-5 py-1.5 hover:bg-amber-700 transition-colors disabled:opacity-50" :disabled="tagSaving" @click="saveTagEdits">{{ tagSaving ? 'Saving…' : 'Save' }}</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Track tag edit modal -->
    <Teleport to="body">
      <div v-if="editTrackOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50" @click.self="closeTrackEditor">
        <div class="bg-white w-full max-w-sm mx-4 shadow-xl">
          <div class="px-6 py-4 border-b border-stone-200">
            <h2 class="font-serif text-lg font-semibold">Edit Track Tags</h2>
          </div>
          <div class="px-6 py-5 space-y-4">
            <div>
              <label class="block text-xs uppercase tracking-widest text-stone-600 mb-1.5">Title</label>
              <input v-model="trackEdits.title" class="w-full border-b border-stone-300 py-1 text-sm bg-transparent outline-none focus:border-amber-700 transition-colors" placeholder="Track title…" />
            </div>
            <div>
              <label class="block text-xs uppercase tracking-widest text-stone-600 mb-1.5">Artist</label>
              <input v-model="trackEdits.artist" class="w-full border-b border-stone-300 py-1 text-sm bg-transparent outline-none focus:border-amber-700 transition-colors" placeholder="Track artist…" />
            </div>
            <div>
              <label class="block text-xs uppercase tracking-widest text-stone-600 mb-1.5">Track #</label>
              <input v-model="trackEdits.track" type="number" class="w-full border-b border-stone-300 py-1 text-sm bg-transparent outline-none focus:border-amber-700 transition-colors" placeholder="e.g. 3" />
            </div>
          </div>
          <div class="px-6 py-4 border-t border-stone-200 flex justify-end items-center gap-3">
            <span v-if="trackSaveError" class="text-xs text-red-500 mr-auto">{{ trackSaveError }}</span>
            <button class="text-sm text-stone-600 hover:text-stone-800 transition-colors disabled:opacity-50" :disabled="trackSaving" @click="closeTrackEditor">Cancel</button>
            <button class="bg-stone-900 text-white text-sm px-5 py-1.5 hover:bg-amber-700 transition-colors disabled:opacity-50" :disabled="trackSaving" @click="saveTrackEdits">{{ trackSaving ? 'Saving…' : 'Save' }}</button>
          </div>
        </div>
      </div>

      <!-- Cover search modal -->
      <div v-if="coverSearchOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" @click.self="closeCoverSearch">
        <div class="bg-white w-full max-w-md shadow-xl rounded-xl flex flex-col max-h-[80vh]">
          <div class="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
            <h3 class="font-serif text-lg font-semibold">Pick a cover</h3>
            <button class="text-stone-600 hover:text-stone-900" @click="closeCoverSearch">✕</button>
          </div>
          <div class="px-5 py-4 overflow-y-auto">
            <div v-if="coverSearchLoading && !coverCandidates.length" class="py-10 text-center text-stone-600 text-sm">Searching…</div>
            <div v-else-if="!coverCandidates.length" class="py-10 text-center text-stone-600 text-sm">No covers found.</div>
            <div v-else class="grid grid-cols-3 gap-3">
              <button v-for="(c, i) in coverCandidates" :key="i"
                class="relative aspect-square rounded-lg overflow-hidden border border-stone-200 hover:border-amber-600 focus:border-amber-600 disabled:opacity-40 transition-colors"
                :disabled="coverSaving"
                @click="chooseCover(c)"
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
              <input type="file" accept="image/*" class="hidden" :disabled="coverSaving" @change="uploadAlbumCover" />
            </label>
            <button class="text-xs px-4 py-2 rounded-full border border-stone-200 hover:border-stone-400 transition-colors" @click="closeCoverSearch">{{ coverSaving ? 'Close' : 'Cancel' }}</button>
          </div>
        </div>
      </div>
    </Teleport>

  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePlayerStore } from '../stores/player'
import { useFiltersStore } from '../stores/filters'
import { getAlbumPage, getNewestAlbums, getRandomAlbums, getAlbum, getArtists, downloadZip } from '../api/subsonic'
import { saveAlbumTags, saveTrackTags } from '../api/tags'
import { sidecarAlbumCover, albumCover, onAlbumCoverError, searchAlbumCovers } from '../api/covers'
import { GENRES } from '../api/genres'
import { useCoverSearch } from '../composables/useCoverSearch'
import TrackItem from '../components/TrackItem.vue'
import AlbumRating from '../components/AlbumRating.vue'
import { useConfigStore } from '../stores/config'
import { useRatingsStore } from '../stores/ratings'
import { setRating } from '../api/chat'

const route  = useRoute()
const router = useRouter()
const player = usePlayerStore()
const config = useConfigStore()
const ratings = useRatingsStore()


const loading        = ref(false)
const albums         = ref([])
const recentAlbums   = ref([])
const discoverAlbums = ref([])
// Mobile sort modes. The ids ARE the Subsonic getAlbumList2 types, so switching
// sort just re-pages the list from the server — no client-side re-sorting.
const SORTS = [
  { id: 'alphabeticalByName', label: 'A–Z'      },
  { id: 'newest',             label: 'Added'    },
  { id: 'random',             label: 'Discover' },
]
const sort = ref('alphabeticalByName')
const currentAlbum = ref(null)
const albumTracks  = ref([])
// Set by Artists.vue when it opens an album; drives the breadcrumb.
const fromArtist = computed(() => route.params.id ? window.history.state?.artist : null)

const selectedIds = ref([])
watch(albumTracks, () => { selectedIds.value = [] })
function toggleSelected(id) {
  const i = selectedIds.value.indexOf(id)
  if (i === -1) selectedIds.value.push(id)
  else selectedIds.value.splice(i, 1)
}
function downloadAlbumOrSelected() {
  const tracks = selectedIds.value.length
    ? albumTracks.value.filter(t => selectedIds.value.includes(t.id))
    : albumTracks.value
  downloadZip(tracks, displayTitle.value)
}
const showLocation = ref(false)
const albumDetailCoverSrc   = ref(null)
const albumDetailCoverState = ref('loading') // 'loading' | 'sidecar' | 'failed'

const {
  open: coverSearchOpen, loading: coverSearchLoading, candidates: coverCandidates,
  saving: coverSaving, error: coverSearchError,
  search: searchCovers, close: closeCoverSearch, upload: uploadCover, uploadFromUrl: uploadCoverFromUrl,
} = useCoverSearch()

const TAGS_PREFIX  = 'attic_tags_'
const GENRE_PREFIX = 'attic_genre_'
const tagsVersion  = ref(0)

const editTagsOpen     = ref(false)
const showTagGenreList = ref(false)
const tagEdits = reactive({ title: '', artist: '', albumArtist: '', year: '', genre: '', rating: '' })
const tagSaving    = ref(false)
const tagSaveError = ref('')

const editTrackOpen  = ref(false)
const trackEdits     = reactive({ title: '', artist: '', track: '' })
const trackSaving    = ref(false)
const trackSaveError = ref('')
let   editingTrack   = null

function readAlbumTags(id) {
  try { const raw = localStorage.getItem(TAGS_PREFIX + id); return raw ? JSON.parse(raw) : {} } catch { return {} }
}

const albumTags = computed(() => {
  tagsVersion.value
  return currentAlbum.value?.id ? readAlbumTags(currentAlbum.value.id) : {}
})

const displayTitle  = computed(() => albumTags.value.title  || currentAlbum.value?.name   || '')
const displayArtist = computed(() => albumTags.value.artist || currentAlbum.value?.artist  || '')
const displayYear   = computed(() => albumTags.value.year   || currentAlbum.value?.year    || null)
const displayGenre  = computed(() => {
  if (albumTags.value.genre) return albumTags.value.genre
  try { const g = localStorage.getItem(GENRE_PREFIX + currentAlbum.value?.id); if (g) return g } catch {}
  return currentAlbum.value?.genre || null
})

const albumPath = computed(() => {
  const firstTrack = albumTracks.value[0]
  if (!firstTrack?.path) return ''
  // Return the directory part of the path
  const parts = firstTrack.path.split('/')
  parts.pop() // remove filename
  return parts.join('/')
})

const filteredTagGenreList = computed(() => {
  const q = tagEdits.genre.toLowerCase().trim()
  return q ? GENRES.filter(g => g.toLowerCase().includes(q)) : GENRES
})

// The on-disk folder identity (album artist + album name as indexed). The sidecar
// locates the folder by this, and it does NOT change when tags are edited.
function albumDiskIdentity() {
  const al = currentAlbum.value
  const tags = readAlbumTags(al.id)
  return {
    artist: tags._diskArtist || al.albumArtist || al.artist || '',
    album:  tags._diskAlbum  || al.name || '',
  }
}

function openTagEditor() {
  if (!currentAlbum.value) return
  tagEdits.title       = displayTitle.value
  tagEdits.artist      = albumTags.value.artist || currentAlbum.value.artist || ''
  tagEdits.albumArtist = albumTags.value.albumArtist || currentAlbum.value.albumArtist || currentAlbum.value.artist || ''
  tagEdits.year        = displayYear.value ? String(displayYear.value) : ''
  tagEdits.genre       = displayGenre.value || ''
  tagEdits.rating      = ratings.of(currentAlbum.value)?.rating?.toFixed(1) ?? ''
  tagSaveError.value = ''
  showTagGenreList.value = false
  editTagsOpen.value = true
}

function closeTagEditor() {
  editTagsOpen.value = false
  showTagGenreList.value = false
}

async function saveTagEdits() {
  if (!currentAlbum.value || tagSaving.value) return
  const al = currentAlbum.value
  const id = al.id
  const title       = tagEdits.title.trim()
  const artist      = tagEdits.artist.trim()
  const albumArtist = tagEdits.albumArtist.trim()
  const year        = parseInt(tagEdits.year) || null
  const genre       = tagEdits.genre.trim()
  const { artist: diskArtist, album: diskAlbum } = albumDiskIdentity()

  tagSaveError.value = ''
  tagSaving.value = true
  const rating = tagEdits.rating.trim().replace(',', '.')
  const oldRating = ratings.of(al)?.rating?.toFixed(1) ?? ''
  if (rating && rating !== oldRating) {
    try {
      await setRating(al.albumArtist || al.artist, al.name, rating)
      await ratings.load(true)
    } catch (e) {
      tagSaveError.value = 'Rating failed — ' + (e?.message || 'server unreachable')
      tagSaving.value = false
      return
    }
  }
  try {
    await saveAlbumTags(diskArtist, diskAlbum, albumPath.value, {
      title:       title       || undefined,
      artist:      artist      || undefined,
      albumArtist: albumArtist || undefined,
      year:        year        || undefined,
      genre:       genre       || undefined,
    })
  } catch (e) {
    tagSaveError.value = 'Save failed — ' + (e?.message || 'server unreachable')
    tagSaving.value = false
    return
  }

  // Local override for instant feedback until Gonic finishes re-indexing.
  const updated = { ...readAlbumTags(id) }
  if (title  && title  !== al.name)   updated.title  = title;  else delete updated.title
  if (artist && artist !== al.artist) updated.artist = artist; else delete updated.artist
  if (albumArtist && albumArtist !== (al.albumArtist || al.artist)) updated.albumArtist = albumArtist; else delete updated.albumArtist
  if (year   && year   !== al.year)   updated.year   = year;   else delete updated.year
  if (genre) updated.genre = genre; else delete updated.genre
  updated._diskArtist = diskArtist
  updated._diskAlbum  = diskAlbum
  try { localStorage.setItem(TAGS_PREFIX + id, JSON.stringify(updated)) } catch {}
  tagsVersion.value++
  const listed = albums.value.find(a => a.id === id)
  if (listed && genre) listed.genre = genre
  tagSaving.value = false
  closeTagEditor()
}

// Discogs style button: write it as the genre (same path as a tag edit), then the local override.
async function saveFetchedGenre(genre) {
  const id = currentAlbum.value?.id
  if (!id) return
  const { artist, album } = albumDiskIdentity()
  await saveAlbumTags(artist, album, albumPath.value, { genre })
  try { localStorage.setItem(TAGS_PREFIX + id, JSON.stringify({ ...readAlbumTags(id), genre, _diskArtist: artist, _diskAlbum: album })) } catch {}
  tagsVersion.value++
  const listed = albums.value.find(a => a.id === id)
  if (listed) listed.genre = genre
}

function openTrackEditor(track) {
  editingTrack = track
  trackEdits.title  = track.title  || ''
  trackEdits.artist = track.artist || ''
  trackEdits.track  = track.track ? String(track.track) : ''
  trackSaveError.value = ''
  editTrackOpen.value = true
}

function closeTrackEditor() {
  editTrackOpen.value = false
  editingTrack = null
}

async function saveTrackEdits() {
  if (!editingTrack || !currentAlbum.value || trackSaving.value) return
  const track  = editingTrack
  const title  = trackEdits.title.trim()
  const artist = trackEdits.artist.trim()
  const num    = parseInt(trackEdits.track) || null
  const file   = (track.path || '').split('/').pop()
  if (!file) { trackSaveError.value = 'Track file path unavailable.'; return }
  const { artist: diskArtist, album: diskAlbum } = albumDiskIdentity()

  trackSaveError.value = ''
  trackSaving.value = true
  try {
    await saveTrackTags(diskArtist, diskAlbum, albumPath.value, file, {
      title:  title  || undefined,
      artist: artist || undefined,
      track:  num    || undefined,
    })
  } catch (e) {
    trackSaveError.value = 'Save failed — ' + (e?.message || 'server unreachable')
    trackSaving.value = false
    return
  }

  if (title)  track.title  = title
  if (artist) track.artist = artist
  if (num)    track.track  = num
  trackSaving.value = false
  closeTrackEditor()
}

// Genre/year filter shared with the desktop sidebar dropdowns
// (LibraryFilters.vue) — see src/stores/filters.js.
const filters           = useFiltersStore()
const filterGenre       = computed(() => filters.genre)
const filterYear        = computed(() => filters.year)
const albumQuery        = ref('')

const distinctGenres = computed(() => {
  const genres = [...new Set(albums.value.map(a => a.genre).filter(Boolean))]
  return genres.sort()
})

const distinctYears = computed(() => {
  const years = [...new Set(albums.value.map(a => a.year).filter(Boolean))]
  return years.sort((a, b) => b - a)
})

// The sidebar's dropdowns list what has been paged in so far. A sort change
// resets the pages, so also publish after each page; otherwise the lists would
// be checked against a gonic snapshot they don't describe any more.
watch([distinctGenres, distinctYears], ([genres, years]) => {
  if (genres.length || years.length) filters.publish('albums', genres, years)
})

const filteredAlbums = computed(() => {
  return albums.value.filter(a => {
    if (filterGenre.value && a.genre !== filterGenre.value) return false
    if (filterYear.value  && a.year  !== filterYear.value)  return false
    if (albumQuery.value  && !a.name.toLowerCase().includes(albumQuery.value.toLowerCase())) return false
    return true
  })
})

// Don't let a genre/year filter hide the rest of a still-loading library: if
// the filter matches nothing among the pages fetched so far, keep paging until
// it does or the list is exhausted. (Filters run over what has been paged in,
// like the search box — the whole library is only there once paging is done.)
watch([filteredAlbums, filterGenre, filterYear], ([list, g, y]) => {
  if ((g || y) && !list.length && !allLoaded.value) fillUntilOffscreen()
})

const sentinel   = ref(null)
const allLoaded  = ref(false)
// Paging has its own flag: `loading` is also owned by the album-detail view,
// and sharing it made sentinel hits get dropped while an album was opening.
const loadingMore = ref(false)
const loadError  = ref(false)
const pageSize   = 100
let   pageOffset = 0
let   observer   = null

const carousel      = ref(null)
const canScrollLeft  = ref(false)
const canScrollRight = ref(false)

function onCarouselScroll() {
  if (!carousel.value) return
  canScrollLeft.value  = carousel.value.scrollLeft > 0
  canScrollRight.value = carousel.value.scrollLeft + carousel.value.clientWidth < carousel.value.scrollWidth - 1
}

function scrollCarousel(dir) {
  if (!carousel.value) return
  carousel.value.scrollBy({ left: dir * 320, behavior: 'smooth' })
}

async function loadRecent() {
  const [recent, random] = await Promise.all([getNewestAlbums(20), getRandomAlbums(20)])
  recentAlbums.value   = recent
  discoverAlbums.value = random
  await nextTick()
  onCarouselScroll()
}

async function loadAlbums() {
  albums.value = []
  allLoaded.value = false
  loadError.value = false
  pageOffset = 0
  await loadMore()
}

watch(sort, () => {
  // The new ordering is a fresh gonic snapshot: drop the old genre/year lists
  // so the sidebar stops checking filters against an ordering that is gone.
  filters.publish('albums', [], [])
  loadAlbums()
})

async function loadMore() {
  if (loadingMore.value || allLoaded.value) return
  loadingMore.value = true
  try {
    const page = await getAlbumPage(pageSize, pageOffset, sort.value)
    albums.value.push(...page)
    // ponytail: 'random' hands back a fresh sample per request, so paging it would
    // repeat albums — take one page and stop. Raise pageSize if one page is too few.
    if (sort.value === 'random' || page.length < pageSize) allLoaded.value = true
    else pageOffset += pageSize
  } catch {
    loadError.value = true
  } finally {
    loadingMore.value = false
  }
}

// Keep paging until the sentinel is pushed off-screen. IntersectionObserver
// only fires on threshold crossings, so one short page (a filtered grid, a tall
// window) would leave it visible and never fire again.
async function fillUntilOffscreen() {
  while (!allLoaded.value && sentinel.value &&
         sentinel.value.getBoundingClientRect().top < window.innerHeight) {
    const before = albums.value.length
    await loadMore()
    if (albums.value.length === before) break
    await nextTick()
  }
}

// The sentinel node is destroyed every time the album detail replaces the list,
// so observe whatever node the ref currently holds instead of a stale one.
watch(sentinel, el => {
  if (observer) observer.disconnect()
  observer = null
  if (!el) return
  observer = new IntersectionObserver(entries => {
    if (entries[0].isIntersecting) fillUntilOffscreen()
  }, { threshold: 0.1 })
  observer.observe(el)
})

async function openAlbum(album) {
  currentAlbum.value = null
  loading.value = true
  albumDetailCoverState.value = 'loading'
  showLocation.value = false
  router.push({ name: 'album-detail', params: { id: album.id } })
  try {
    const data = await getAlbum(album.id)
    currentAlbum.value = { ...album, ...data.info }
    albumTracks.value  = data.tracks
    albumDetailCoverSrc.value = albumCover(currentAlbum.value, albumPath.value)
  } finally { loading.value = false }
}

async function playAlbum(album) {
  await openAlbum(album)
  playAlbumTracks()
}

function playAlbumTracks() {
  if (!albumTracks.value.length) return
  player.playTrack(albumTracks.value[0], albumTracks.value, 0)
}

function queueAlbumTracks() {
  player.queue.push(...albumTracks.value)
}

async function openArtistByName(name, e) {
  if (e && e.stopPropagation) e.stopPropagation()
  try {
    const idx = await getArtists()
    for (const g of idx) {
      for (const a of g.artist) {
        if (a.name === name) {
          router.push({ name: 'artist-detail', params: { id: a.id } })
          return
        }
      }
    }
  } catch (err) {
    // ignore
  }
  router.push({ name: 'artists' })
}

function closeAlbum() {
  currentAlbum.value = null
  router.push({ name: 'albums' })
}

onMounted(async () => {
  // The sidebar's filters apply to this page (App.vue sets the scope too).
  filters.setScope('albums')
  // An album link opens only the album; the grid loads when you go back to it.
  if (route.params.id) { openAlbumById(route.params.id); return }
  loadRecent()
  await loadAlbums()
})

onUnmounted(() => {
  if (observer) observer.disconnect()
})

async function openAlbumById(id) {
  currentAlbum.value = null
  loading.value = true
  albumDetailCoverState.value = 'loading'
  showLocation.value = false
  router.push({ name: 'album-detail', params: { id } })
  try {
    const data = await getAlbum(id)
    currentAlbum.value = data.info
    albumTracks.value  = data.tracks
    albumDetailCoverSrc.value = albumCover(currentAlbum.value, albumPath.value)
  } finally { loading.value = false }
}

function onAlbumDetailCoverError() {
  albumDetailCoverState.value = 'failed'
}

async function uploadAlbumCover(e) {
  const file = e.target.files[0]
  if (!file || !currentAlbum.value) return
  const artist = currentAlbum.value.albumArtist || currentAlbum.value.artist
  const album  = currentAlbum.value.name
  await uploadCover(
    `/artist-images/upload?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(album)}&dir=${encodeURIComponent(albumPath.value)}`,
    file, 'cover.jpg',
    () => {
      albumDetailCoverSrc.value = sidecarAlbumCover(artist, album, currentAlbum.value?.id, albumPath.value)
      albumDetailCoverState.value = 'sidecar'
    }
  )
  e.target.value = ''
}

// Save a chosen remote cover: pull its bytes (both CDNs allow CORS) and re-POST
// to the sidecar /upload, same as a device upload.
async function chooseCover(c) {
  if (!currentAlbum.value) return
  const artist = currentAlbum.value.albumArtist || currentAlbum.value.artist
  const album  = currentAlbum.value.name
  await uploadCoverFromUrl(
    c.url,
    `/artist-images/upload?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(album)}&dir=${encodeURIComponent(albumPath.value)}`,
    'cover.jpg',
    () => {
      albumDetailCoverSrc.value = sidecarAlbumCover(artist, album, currentAlbum.value?.id, albumPath.value)
      albumDetailCoverState.value = 'sidecar'
    }
  )
}

// Cover candidates from MusicBrainz + Cover Art Archive; device upload stays available.
async function openCoverSearch() {
  if (!currentAlbum.value) return
  const a = currentAlbum.value
  await searchCovers('album', add => searchAlbumCovers(a.albumArtist || a.artist, a.name, add))
}

watch(() => route.params.id, (id) => {
  if (!id) {
    currentAlbum.value = null
    if (!albums.value.length) { loadRecent(); loadAlbums() }
  } else {
    const album = albums.value.find(a => a.id === id)
    if (album) openAlbum(album)
    else openAlbumById(id)
  }
})
</script>