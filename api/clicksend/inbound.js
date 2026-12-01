import crypto from "node:crypto"
import { db, json, normalisePhone } from "./_shared.js"

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ""))
  const right = Buffer.from(String(b || ""))
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}
function payloadFrom(req) {
  if (req.body && typeof req.body === "object") return req.body
  if (typeof req.body === "string") return Object.fromEntries(new URLSearchParams(req.body))
  return {}
}

export default async function handler(req, res) {
  if (!["POST", "GET"].includes(req.method)) return json(res, 405, { error: "Method not allowed" })
  try {
    const secret = process.env.CLICKSEND_WEBHOOK_SECRET
    const supplied = req.query?.secret || req.headers["x-clicksend-secret"]
    if (!secret || !safeEqual(supplied, secret)) return json(res, 401, { error: "Unauthorised webhook." })
    const data = req.method === "GET" ? req.query : payloadFrom(req)
    const from = normalisePhone(data.from)
    const to = normalisePhone(data.to || process.env.CLICKSEND_SENDER_ID)
    const body = String(data.body || data.message || "").trim()
    if (!from || !to || !body) return json(res, 400, { error: "Inbound message is missing sender, recipient or body." })
    const stop = /^(STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT)$/i.test(body)
    if (stop) {
      await db("/rest/v1/sms_marketing_suppressions", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ phone_number: from, reason: body.toUpperCase(), source: "clicksend" }) })
    }
    const leadUrl = "/rest/v1/leads?or=(" + encodeURIComponent("primary_phone_number.eq." + from + ",secondary_phone_number.eq." + from) + ")&select=marketing_row_id&limit=2"
    const leadResponse = await db(leadUrl)
    if (!leadResponse.ok) throw new Error("Unable to match inbound SMS to a CRM lead.")
    const leads = await leadResponse.json()
    const lead = leads?.length === 1 ? leads[0] : null
    if (lead?.marketing_row_id) {
      const timestamp = Number(data.timestamp_send || data.timestamp)
      const receivedAt = Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp * 1000).toISOString() : new Date().toISOString()
      await db("/rest/v1/sms_messages", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify({ marketing_row_id: lead.marketing_row_id, direction: "inbound", provider: "clicksend", provider_message_id: data.message_id || null, from_number: from, to_number: to, message_body: body, status: "received", received_at: receivedAt, provider_payload: data }) })
    }
    return json(res, 200, { success: true, matched: Boolean(lead), optedOut: stop })
  } catch (error) {
    console.error("ClickSend inbound error:", error)
    return json(res, 500, { error: error.message || "Unable to process inbound SMS." })
  }
}
