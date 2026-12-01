import { db, json, normalisePhone, requireAdmin } from "./_shared.js"

export default async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" })
  try {
    const user = await requireAdmin(req)
    if (!user) return json(res, 401, { error: "Administrator sign-in required." })
    const { marketingRowId, message, campaignId, audienceId } = req.body || {}
    const body = String(message || "").trim()
    if (!marketingRowId || !body) return json(res, 400, { error: "Choose a customer and enter a message." })
    if (body.length > 1600) return json(res, 400, { error: "Message is too long (maximum 1,600 characters)." })
    const leadResponse = await db("/rest/v1/leads?marketing_row_id=eq." + encodeURIComponent(marketingRowId) + "&select=marketing_row_id,primary_phone_number,secondary_phone_number,received_date_time,sms_contact_count,sms_marketing_opt_out&limit=1")
    if (!leadResponse.ok) throw new Error("Unable to load the selected lead.")
    const lead = (await leadResponse.json())?.[0]
    if (!lead) return json(res, 404, { error: "Lead not found." })
    const isCampaignSend = Boolean(campaignId || audienceId)
    let campaignMetadata = {}
    if (isCampaignSend) {
      if (!campaignId || !audienceId) return json(res, 400, { error: "Campaign and audience are both required for campaign sends." })
      const [campaignResponse, audienceResponse] = await Promise.all([
        db("/rest/v1/sms_campaigns?id=eq." + encodeURIComponent(campaignId) + "&select=id,name&limit=1"),
        db("/rest/v1/marketing_audiences?id=eq." + encodeURIComponent(audienceId) + "&select=id,name&limit=1"),
      ])
      if (!campaignResponse.ok || !audienceResponse.ok) throw new Error("Unable to verify campaign and audience.")
      const campaignRecord = (await campaignResponse.json())?.[0]
      const audienceRecord = (await audienceResponse.json())?.[0]
      if (!campaignRecord || !audienceRecord) return json(res, 400, { error: "Selected campaign or audience could not be found." })
      campaignMetadata = {
        campaign_id: campaignRecord.id,
        campaign_name: campaignRecord.name,
        audience_id: audienceRecord.id,
        audience_name: audienceRecord.name,
      }
    }
    const isCampaignSend = Boolean(campaignId || audienceId)
    let campaignMetadata = {}
    if (isCampaignSend) {
      if (!campaignId || !audienceId) return json(res, 400, { error: "Campaign and audience are both required for campaign sends." })
      const [campaignResponse, audienceResponse] = await Promise.all([
        db("/rest/v1/sms_campaigns?id=eq." + encodeURIComponent(campaignId) + "&select=id,name&limit=1"),
        db("/rest/v1/marketing_audiences?id=eq." + encodeURIComponent(audienceId) + "&select=id,name&limit=1"),
      ])
      if (!campaignResponse.ok || !audienceResponse.ok) throw new Error("Unable to verify campaign and audience.")
      const campaignRecord = (await campaignResponse.json())?.[0]
      const audienceRecord = (await audienceResponse.json())?.[0]
      if (!campaignRecord || !audienceRecord) return json(res, 400, { error: "Selected campaign or audience could not be found." })
      campaignMetadata = { campaign_id: campaignRecord.id, campaign_name: campaignRecord.name, audience_id: audienceRecord.id, audience_name: audienceRecord.name }
    }
    const isUkMobile = value => {
      const digits = String(value || "").replace(/[^0-9]/g, "")
      const national = digits.startsWith("0044") ? "0" + digits.slice(4) : digits.startsWith("44") ? "0" + digits.slice(2) : digits
      return /^07\\d{9}$/.test(national)
    }
    let selectedPhone = lead.primary_phone_number || lead.secondary_phone_number
    if (isCampaignSend) {
      const receivedAt = lead.received_date_time ? new Date(lead.received_date_time).getTime() : 0
      const oneYearAgo = new Date()
      oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1)
      if (!receivedAt || receivedAt < oneYearAgo.getTime()) return json(res, 409, { error: "SMS campaigns are restricted to leads received within the last year." })
      selectedPhone = isUkMobile(lead.primary_phone_number) ? lead.primary_phone_number : isUkMobile(lead.secondary_phone_number) ? lead.secondary_phone_number : null
      if (!selectedPhone) return json(res, 409, { error: "SMS campaigns require a valid UK mobile number." })
    }
    const to = normalisePhone(selectedPhone)
    const from = normalisePhone(process.env.CLICKSEND_SENDER_ID)
    if (!to || !from) return json(res, 400, { error: "A valid UK customer number and CLICKSEND_SENDER_ID are required." })
    if (lead.sms_marketing_opt_out) return json(res, 409, { error: "This customer has opted out of SMS marketing. Do not message them." })
    const username = process.env.CLICKSEND_USERNAME
    const apiKey = process.env.CLICKSEND_API_KEY
    if (!username || !apiKey) return json(res, 503, { error: "ClickSend credentials are not configured." })
    const response = await fetch("https://rest.clicksend.com/v3/sms/send", {
      method: "POST",
      headers: { Authorization: "Basic " + Buffer.from(username + ":" + apiKey).toString("base64"), "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ source: "Homeshield CRM", from, to, body, custom_string: String(marketingRowId) }] }),
      signal: AbortSignal.timeout(20000),
    })
    const result = await response.json().catch(() => ({}))
    const sent = result?.data?.messages?.[0]
    if (!response.ok || !sent || sent.status !== "SUCCESS") {
      const reason = sent?.status || result?.response_msg || "ClickSend rejected the message."
      await db("/rest/v1/sms_messages", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ marketing_row_id: marketingRowId, direction: "outbound", provider: "clicksend", from_number: from, to_number: to, message_body: body, status: "failed", error_message: String(reason), created_by: user.id, provider_payload: result, ...campaignMetadata }) })
      return json(res, 502, { error: String(reason) })
    }
    const sentAt = new Date().toISOString()
    const inserted = await db("/rest/v1/sms_messages", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ marketing_row_id: marketingRowId, direction: "outbound", provider: "clicksend", provider_message_id: sent.message_id, from_number: from, to_number: to, message_body: body, status: "sent", sent_at: sentAt, message_cost: Number.isFinite(Number(sent.message_price)) ? Number(sent.message_price) : (Number.isFinite(Number(result?.data?.total_price)) ? Number(result.data.total_price) : null), message_parts: Number.isFinite(Number(sent.message_parts)) ? Number(sent.message_parts) : null, created_by: user.id, provider_payload: result, ...campaignMetadata }) })
    if (!inserted.ok) throw new Error("SMS was accepted by ClickSend but could not be saved to the CRM.")
    const contactUpdate = await db("/rest/v1/leads?marketing_row_id=eq." + encodeURIComponent(marketingRowId), {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        sms_contacted: true,
        last_sms_sent_at: sentAt,
        sms_contact_count: Number(lead.sms_contact_count || 0) + 1,
      }),
    })
    if (!contactUpdate.ok) {
      console.error("SMS sent and logged, but lead contact tracking could not be updated:", await contactUpdate.text().catch(() => "Unknown database error"))
      return json(res, 200, { success: true, trackingUpdated: false, warning: "SMS sent, but the lead's SMS contact fields could not be updated. Check that the SMS tracking columns exist on leads." , message: (await inserted.json())?.[0] || null })
    }
    return json(res, 200, { success: true, trackingUpdated: true, message: (await inserted.json())?.[0] || null })
  } catch (error) {
    console.error("ClickSend send error:", error)
    return json(res, 500, { error: error.message || "Unable to send SMS." })
  }
}
