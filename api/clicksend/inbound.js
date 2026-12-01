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
    if (!secret || !safeEqual(supplied, secret)) {
      console.warn("ClickSend inbound webhook rejected: missing or invalid secret.")
      return json(res, 401, { error: "Unauthorised webhook." })
    }
    const data = req.method === "GET" ? req.query : payloadFrom(req)
    const from = normalisePhone(data.from)
    const to = normalisePhone(data.to || process.env.CLICKSEND_SENDER_ID)
    const body = String(data.body || data.message || "").trim()
    if (!from || !to || !body) {
      console.warn("ClickSend inbound webhook received an incomplete payload.", { hasFrom: Boolean(from), hasTo: Boolean(to), hasBody: Boolean(body), keys: Object.keys(data || {}) })
      return json(res, 400, { error: "Inbound message is missing sender, recipient or body." })
    }
    console.info("ClickSend inbound SMS received.", { hasMessageId: Boolean(data.message_id), hasTimestamp: Boolean(data.timestamp_send || data.timestamp) })
    const stop = /^(STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT)$/i.test(body)
    // Prefer the lead attached to the most recent outbound SMS to this number.
    // This avoids ambiguity where the same phone is duplicated across imported lead rows.
    const outboundResponse = await db("/rest/v1/sms_messages?direction=eq.outbound&to_number=eq." + encodeURIComponent(from) + "&select=marketing_row_id&order=created_at.desc&limit=1")
    if (!outboundResponse.ok) throw new Error("Unable to find the originating SMS conversation.")
    const outboundRows = await outboundResponse.json()
    let lead = outboundRows?.[0]?.marketing_row_id ? { marketing_row_id: outboundRows[0].marketing_row_id } : null

    // If there is no outbound history, use a conservative exact match on the normalised phone.
    if (!lead) {
      const leadUrl = "/rest/v1/leads?or=(" + encodeURIComponent("primary_phone_number.eq." + from + ",secondary_phone_number.eq." + from) + ")&select=marketing_row_id&limit=2"
      const leadResponse = await db(leadUrl)
      if (!leadResponse.ok) throw new Error("Unable to match inbound SMS to a CRM lead.")
      const leads = await leadResponse.json()
      lead = leads?.length === 1 ? leads[0] : null
    }
    if (stop) {
      const optOutPath = lead?.marketing_row_id
        ? "/rest/v1/leads?marketing_row_id=eq." + encodeURIComponent(lead.marketing_row_id)
        : "/rest/v1/leads?or=(" + encodeURIComponent("primary_phone_number.eq." + from + ",secondary_phone_number.eq." + from) + ")"
      const optOutUpdate = await db(optOutPath, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ sms_marketing_opt_out: true, sms_opted_out_at: new Date().toISOString(), sms_opt_out_reason: body.toUpperCase() }),
      })
      if (!optOutUpdate.ok) throw new Error("Unable to mark the lead as opted out of SMS marketing.")
    }
    const timestamp = Number(data.timestamp_send || data.timestamp)
    const receivedAt = Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp * 1000).toISOString() : new Date().toISOString()
    const saveResponse = await db("/rest/v1/sms_messages", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify({ marketing_row_id: lead?.marketing_row_id || null, direction: "inbound", provider: "clicksend", provider_message_id: data.message_id || null, from_number: from, to_number: to, message_body: body, status: "received", received_at: receivedAt, provider_payload: data }) })
    if (!saveResponse.ok) throw new Error("Unable to save inbound SMS.")
    console.info("ClickSend inbound SMS processed.", { matched: Boolean(lead), optedOut: stop })
    return json(res, 200, { success: true, matched: Boolean(lead), unmatched: !lead, optedOut: stop })
  } catch (error) {
    console.error("ClickSend inbound error:", error)
    return json(res, 500, { error: error.message || "Unable to process inbound SMS." })
  }
}
