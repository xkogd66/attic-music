import { authHeaders } from './subsonic'

// Album of the day — chosen and remembered per user by chat-server (/aotd),
// never repeated until every album has been shown.

// Local date as YYYY-MM-DD ('sv' formats that way).
export const today = () => new Date().toLocaleDateString('sv')

// { date, cycle, album } for today; picks and stores it on first call of the day.
export async function getAlbumOfTheDay() {
  const res = await fetch(`/chat-api/aotd?date=${today()}`, { cache: 'no-store', headers: authHeaders() })
  if (!res.ok) throw new Error(`album of the day failed (${res.status})`)
  return res.json()
}

// Past albums of the day, newest first: [{ date, cycle, album }].
export async function getAlbumOfTheDayHistory() {
  const res = await fetch('/chat-api/aotd/history', { cache: 'no-store', headers: authHeaders() })
  if (!res.ok) throw new Error(`album of the day history failed (${res.status})`)
  return res.json()
}
