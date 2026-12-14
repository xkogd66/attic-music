import { authHeaders } from './subsonic'

// Album of the day — chosen and remembered per user by chat-server (/aotd),
// never repeated until every album has been shown.

// Local date as YYYY-MM-DD ('sv' formats that way).
export const today = () => new Date().toLocaleDateString('sv')

// { date, cycle, album } for today; picks and stores it on first call of the day.
// Returns { dismissed: true } (no album) once this user has skipped today —
// skipping is account-local, so it holds on every device.
export async function getAlbumOfTheDay() {
  const res = await fetch(`/chat-api/aotd?date=${today()}`, { cache: 'no-store', headers: authHeaders() })
  if (!res.ok) throw new Error(`album of the day failed (${res.status})`)
  return res.json()
}

// Skip today's album for this account (all devices). Stored server-side as a
// dismissal, not a pick, so it doesn't count as a seen album.
export async function skipAlbumOfTheDay() {
  const res = await fetch(`/chat-api/aotd/skip?date=${today()}`, { method: 'POST', headers: authHeaders() })
  if (!res.ok) throw new Error(`album of the day skip failed (${res.status})`)
  return res.json()
}

// Draw a different album for today. The one shown is dropped — not kept as
// the album of the day and not counted as seen — and the next album comes off
// the queue, so it is always one not yet seen this cycle.
// Returns { date, cycle, album } like getAlbumOfTheDay().
export async function rerollAlbumOfTheDay() {
  const res = await fetch(`/chat-api/aotd/reroll?date=${today()}`, { method: 'POST', headers: authHeaders() })
  if (!res.ok) throw new Error(`album of the day reroll failed (${res.status})`)
  return res.json()
}

// Past albums of the day, newest first: [{ date, cycle, album }].
export async function getAlbumOfTheDayHistory() {
  const res = await fetch('/chat-api/aotd/history', { cache: 'no-store', headers: authHeaders() })
  if (!res.ok) throw new Error(`album of the day history failed (${res.status})`)
  return res.json()
}

// True once chat-server has an entry for today — the server's own record is
// what says whether today's album exists, not a client flag.
export const hasToday = history => history.some(h => h.date === today())
