import crypto from "node:crypto"

export function normalisePhone(value) {
  let phone = String(value || "").replace(/[\s().-]/g, "")
  if (phone.startsWith("00")) phone = "+" + phone.slice(2)
  if (/^0\d{10}$/.test(phone)) phone = "+44" + phone.slice(1)
  if (/^44\d{10}$/.test(phone)) phone = "+" + phone
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null
}

export async function db(path, options = {}) {
  const base = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/$/, "")
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!base || !key) throw new Error("Supabase server credentials are not configured.")
  return fetch(base + path, { ...options, headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(options.headers || {}) }, signal: AbortSignal.timeout(15000) })
}

export async function requireAdmin(req) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "")
  if (!token) return null
  const base = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/$/, "")
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!base || !anon) throw new Error("Supabase authentication configuration is missing.")
  const response = await fetch(base + "/auth/v1/user", { headers: { apikey: anon, Authorization: "Bearer " + token }, signal: AbortSignal.timeout(10000) })
  if (!response.ok) return null
  const user = await response.json()
  const profileResponse = await db("/rest/v1/profiles?auth_user_id=eq." + encodeURIComponent(user.id) + "&select=permission_level&limit=1")
  if (!profileResponse.ok) throw new Error("Unable to verify CRM permissions.")
  const profiles = await profileResponse.json()
  return Number(profiles?.[0]?.permission_level) >= 4 ? user : null
}

export function json(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json")
  res.end(JSON.stringify(body))
}
