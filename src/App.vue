<template>
  <div v-if="ready" class="h-[100dvh] md:h-full flex flex-col bg-stone-50 text-stone-900 overflow-hidden">

    <!-- Logged out: the login screen is all that exists. The library layout is
         not rendered at all, so nothing behind it can mount or fetch. -->
    <template v-if="config.loggedIn">

      <!-- DESKTOP: sidebar + content (not mounted in mini-player mode) -->
      <div v-if="!ui.minimal" class="hidden md:flex flex-1 overflow-hidden">
        <SideBar v-if="!ui.hideSidebar" :show-filters="!!filterScope" />
        <main class="flex-1 flex flex-col overflow-hidden">
          <RouterView />
        </main>
      </div>

      <!-- MOBILE: full width content -->
      <div v-if="!ui.minimal" class="flex md:hidden flex-1 flex-col overflow-hidden">
        <RouterView />
      </div>

      <!-- PLAYER (handles desktop footer + mobile mini/full/bottomnav internally) -->
      <Player />


    </template>

    <RouterView v-else />

  </div>
</template>

<script setup>
import { ref, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useConfigStore } from './stores/config'
import { useFiltersStore } from './stores/filters'
import SideBar from './components/SideBar.vue'
import Player  from './components/Player.vue'
import { useUiStore } from './stores/ui'
import { getUser } from './api/subsonic'

const config = useConfigStore()
const ui     = useUiStore()
const filters = useFiltersStore()
const route  = useRoute()
const router = useRouter()
const ready  = ref(false)

// What the sidebar's genre/year dropdowns filter. They are hidden everywhere
// else (Sidebar Home/Playlists/Tools/Search have nothing to filter).
const FILTER_SCOPES = {
  artists:     'artists',
  'artist-detail': 'artists',
  albums:      'albums',
  'album-detail':  'albums',
}
const filterScope = ref(null)
watch(
  () => route.name,
  (name) => {
    filterScope.value = FILTER_SCOPES[name] ?? null
    if (filterScope.value) filters.setScope(filterScope.value)
  },
  { immediate: true }
)


// Electron only: log in silently from the credentials remembered in the
// Keychain-backed store. Nothing remembered, or the ping fails (offline, changed
// password) → fall through to the login form, pre-filled.
async function autoLogin() {
  const creds = window.attic
    ? await window.attic.getCredentials?.()
    : JSON.parse(localStorage.getItem('attic-session') || 'null')
  if (!creds) return
  config.server   = creds.server
  config.username = creds.username
  config.password = creds.password
  try {
    const user = await getUser()
    config.saveSession(user.adminRole)
    await router.isReady() // the first navigation may already have bounced to /login
    if (router.currentRoute.value.name === 'login') router.replace('/aotd')
  } catch (_) {}
}

onMounted(async () => {
  // Paint from the cached config instead of waiting on /config.json; no cache
  // yet (first ever load) still blocks, since the server URL has to be known.
  if (localStorage.getItem('attic-config')) ready.value = true
  await config.load()
  await autoLogin()
  ready.value = true
})
</script>