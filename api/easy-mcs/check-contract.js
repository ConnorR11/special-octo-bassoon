import { createClient } from "@supabase/supabase-js"

const json = (res, status, body) => {
  res.setHeader("Content-Type", "application/json")
  res.setHeader("Cache-Control", "no-store")
  return res.status(status).json(body)
}

export default async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed." })

  const authorization = req.headers?.authorization || req.headers?.Authorization || ""
  const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : ""
  if (!accessToken) return json(res, 401, { error: "Please sign in before checking this contract." })

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return json(res, 500, { error: "Storage configuration is missing." })

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    const { data: userData, error: userError } = await supabase.auth.getUser(accessToken)
    if (userError || !userData?.user) return json(res, 401, { error: "Your session has expired. Please sign in again." })

    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {})
    const dealId = String(body.deal_id || "").trim()
    if (!dealId) return json(res, 400, { error: "deal_id is required." })

    const { data: deal, error: dealError } = await supabase
      .from("deals")
      .select("id,appointment_row_id")
      .eq("id", dealId)
      .maybeSingle()
    if (dealError) throw dealError
    if (!deal) return json(res, 404, { error: "Project not found." })

    const appointmentRowId = String(deal.appointment_row_id || "").trim()
    if (!appointmentRowId || appointmentRowId.includes("/") || appointmentRowId.includes("..")) {
      return json(res, 200, { exists: false, status: "Incomplete" })
    }

    const folder = `contract-pdfs/${appointmentRowId}`
    const { data: files, error: storageError } = await supabase.storage
      .from("signatures")
      .list(folder, { limit: 100, sortBy: { column: "name", order: "desc" } })
    if (storageError) throw storageError

    const exists = (files || []).some(file =>
      file?.name &&
      !file.name.startsWith(".") &&
      String(file.name).toLowerCase().endsWith(".pdf") &&
      !file.id?.startsWith("folder")
    )

    return json(res, 200, { exists, status: exists ? "Complete" : "Incomplete" })
  } catch (error) {
    console.error("Easy MCS contract storage check failed:", error)
    return json(res, 500, { error: "Unable to check the contract PDF in storage." })
  }
}
