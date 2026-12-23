import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useConfigStore = defineStore('config', () => {
  const server     = ref('')
  const username   = ref('')
  const password   = ref('')
  const isAdmin    = ref(false)
  const loggedIn   = ref(false)

  // /config.json is static (baked into the image by CI), so the last copy is
  // reused on first paint and refreshed behind it — same stale-while-revalidate
  // as Home's attic-home cache. Without this, App.vue's `ready` gate held the
  // whole UI blank until the fetch came back.
  const CONFIG_KEY = 'attic-config'

  async function load() {
    try {
      const cached = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null')
      if (cached) {
        if (cached.server)   server.value   = cached.server
        if (cached.username) username.value = cached.username
      }
    } catch(e) {}

    // Fetch server-side config first (from k8s configmap/secret)
    try {
      const res = await fetch('/config.json')
      const cfg = await res.json()
      if (cfg.server)     server.value     = cfg.server
      if (cfg.username)   username.value   = cfg.username
      try { localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg)) } catch(e) {}
    } catch(e) {}

    // No session is restored: credentials live in memory only, so a reload or a
    // new tab always requires logging in again. Clear any entry written by an
    // older build so a plaintext password doesn't linger on disk.
    try { localStorage.removeItem('attic_cfg') } catch(e) {}
  }

  // admin = gonic's adminRole for this user. Only hides UI; the sidecar and
  // chat-server enforce it themselves.
  function saveSession(admin) {
    isAdmin.value  = !!admin
    loggedIn.value = true
  }

  function logout() {
    password.value = ''
    isAdmin.value  = false
    loggedIn.value = false
    // Electron only: forget the remembered login so we don't silently log back in.
    window.attic?.clearCredentials?.()
  }

  return { server, username, password, isAdmin, loggedIn, load, saveSession, logout }
})
