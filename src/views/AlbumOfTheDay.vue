<template>
  <div class="flex flex-col h-full overflow-hidden">
    <div class="flex-1 overflow-y-auto pt-5 pb-40 md:pb-6">
      <div class="px-4 text-xs font-medium uppercase tracking-widest text-stone-600 mb-3">Albums of the day</div>
      <div v-if="loading" class="flex items-center justify-center py-24 text-stone-600 text-sm">Loading…</div>
      <div v-else-if="error" class="px-4 text-sm text-stone-600">{{ error }}</div>
      <div v-else-if="!history.length" class="px-4 text-sm text-stone-600">None yet.</div>
      <div v-else class="grid gap-x-3 gap-y-5 px-4" style="grid-template-columns:repeat(auto-fill,minmax(7.5rem,1fr))">
        <div
          v-for="h in history" :key="h.date"
          class="min-w-0 cursor-pointer"
          @click="router.push({ name: 'album-detail', params: { id: h.album.id } })"
        >
          <div class="aspect-square bg-amber-50 rounded-xl overflow-hidden mb-1.5 relative">
            <div class="w-full h-full flex items-center justify-center text-3xl">💿</div>
            <img loading="lazy" :src="albumCover(h.album)" :alt="h.album.name" class="absolute inset-0 w-full h-full object-cover" @error="e => onAlbumCoverError(e, h.album)" />
          </div>
          <div class="text-xs font-medium truncate leading-tight">{{ h.album.name }}</div>
          <div class="text-xs text-stone-600 truncate">{{ h.album.albumArtist || h.album.artist }}</div>
          <div class="text-xs text-amber-700">{{ fmtDate(h.date) }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { getAlbumOfTheDayHistory } from '../api/aotd'
import { albumCover, onAlbumCoverError } from '../api/covers'

const router  = useRouter()
const history = ref([])
const loading = ref(true)
const error   = ref('')

const fmtDate = d => new Date(`${d}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

onMounted(async () => {
  try {
    history.value = await getAlbumOfTheDayHistory()
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
})
</script>
