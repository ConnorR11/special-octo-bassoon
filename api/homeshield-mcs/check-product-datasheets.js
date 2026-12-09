import { createClient } from "@supabase/supabase-js"

const json = (res, status, body) => {
  res.setHeader("Content-Type", "application/json")
  res.setHeader("Cache-Control", "no-store")
  return res.status(status).json(body)
}
const clean = value => String(value || "").trim().toLowerCase().replace(/\s+/g, " ")
const asArray = value => Array.isArray(value) ? value.filter(item => item && typeof item === "object") : []

function getHardwareData(deal) {
  const calculation = deal?.current_epvs_calculation || {}
  return calculation?.data || calculation || {}
}

function getComponents(data) {
  const sources = [
    data?.hardware,
    data?.openSolar?.hardware,
    data?.open_solar?.hardware,
  ].filter(source => source && typeof source === "object")

  const items = type => sources.flatMap(source => asArray(source[type]))
  const panels = [...items("panels"), ...asArray(data?.panels)]
  const batteries = [...items("batteries"), ...asArray(data?.batteries)]
  const inverters = [...items("inverters"), ...asArray(data?.inverters)]

  const arrays = asArray(data?.arrays)
  const hasPanels = panels.length > 0 || arrays.length > 0 ||
    Number(data?.panelQuantity || data?.panel_quantity || data?.panelCount || data?.panel_count || 0) > 0 ||
    Boolean(data?.panelModel || data?.panel_model || data?.panelName || data?.panel_name)
  const hasBattery = batteries.length > 0 || Boolean(data?.battery || data?.storage) ||
    Number(data?.batteryQuantity || data?.battery_quantity || data?.batteryCapacity || data?.battery_capacity || 0) > 0 ||
    Boolean(data?.batteryModel || data?.battery_model || data?.batteryName || data?.battery_name)
  const hasInverter = inverters.length > 0 || Boolean(data?.inverter) ||
    Boolean(data?.inverterModel || data?.inverter_model || data?.inverterName || data?.inverter_name || data?.inverterType || data?.inverter_type)

  const collectNames = (list, legacy, fallback) => {
    const values = []
    for (const item of list) {
      const model = item?.model || item?.name
      const manufacturer = item?.manufacturer || item?.make || item?.brand
      if (model) values.push(String(model))
      if (manufacturer && model) values.push(String(manufacturer) + " " + String(model))
    }
    if (legacy && typeof legacy === "object") {
      const model = legacy.model || legacy.name
      const manufacturer = legacy.manufacturer || legacy.make || legacy.brand
      if (model) values.push(String(model))
      if (manufacturer && model) values.push(String(manufacturer) + " " + String(model))
    }
    if (fallback) values.push(String(fallback))
    return [...new Set(values.map(clean).filter(value => value.length >= 3))]
  }

  return [
    { key: "panels", present: hasPanels, names: collectNames(panels, null, data?.panelModel || data?.panel_model || data?.panelName || data?.panel_name) },
    { key: "battery", present: hasBattery, names: collectNames(batteries, data?.battery || data?.storage, data?.batteryModel || data?.battery_model || data?.batteryName || data?.battery_name) },
    { key: "inverter", present: hasInverter, names: collectNames(inverters, data?.inverter, data?.inverterModel || data?.inverter_model || data?.inverterName || data?.inverter_name || data?.inverterType || data?.inverter_type) },
  ].filter(component => component.present)
}

function matchesProduct(product, names) {
  const model = clean(product?.model)
  const name = clean(product?.name)
  const manufacturer = clean(product?.manufacturer)
  const candidates = [
    model,
    name,
    [manufacturer, model].filter(Boolean).join(" "),
    [manufacturer, name].filter(Boolean).join(" "),
  ].map(clean).filter(value => value.length >= 3)
  return candidates.some(candidate => names.some(value =>
    candidate === value || candidate.includes(value) || value.includes(candidate)
  ))
}

export default async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed." })

  const authorization = req.headers?.authorization || req.headers?.Authorization || ""
  const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : ""
  if (!accessToken) return json(res, 401, { error: "Please sign in before checking product datasheets." })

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

    const { data: deal, error: dealError } = await supabase.from("deals").select("id,appointment_row_id,current_epvs_calculation,homeshield_mcs_document_status").eq("id", dealId).maybeSingle()
    if (dealError) throw dealError
    if (!deal) return json(res, 404, { error: "Project not found." })

    let data = getHardwareData(deal)
    const required = getComponents(data)
    const saved = deal.homeshield_mcs_document_status || {}
    const automatic = saved._automatic || {}
    const signature = JSON.stringify(deal.current_epvs_calculation || null)
    if (!body.force && automatic.CC6?.signature === signature && automatic.CC6?.status && automatic.CC6?.result) {
      return json(res, 200, { ...automatic.CC6.result, cached: true, checked_at: automatic.CC6.checked_at })
    }
    if (!required.length) {
      const result = { status: "Incomplete", required: [], found: [], missing: [], components: [], message: "No panel, battery or inverter equipment was found in the current JSON." }
      const checkedAt = new Date().toISOString()
      const next = { ...saved, Proposal: { ...(saved.Proposal || {}), CC6: result.status }, _automatic: { ...automatic, CC6: { status: result.status, signature, checked_at: checkedAt, result } } }
      const { error: saveError } = await supabase.from("deals").update({ homeshield_mcs_document_status: next }).eq("id", dealId)
      if (saveError) throw saveError
      return json(res, 200, { ...result, cached: false, checked_at: checkedAt })
    }

    const { data: products, error: productsError } = await supabase
      .from("products")
      .select("name,type,model,manufacturer,datasheet_path,active")
      .eq("active", true)
      .not("datasheet_path", "is", null)
    if (productsError) throw productsError

    const results = await Promise.all(required.map(async component => {
      const productTypes = component.key === "panels" ? ["panel", "panels"] : [component.key]
      const product = (products || []).find(item =>
        productTypes.includes(clean(item?.type)) &&
        matchesProduct(item, component.names) &&
        String(item?.datasheet_path || "").trim()
      )
      const equipmentName = component.names[0] || "Model not identified in JSON"
      if (!product) return { type: component.key, equipment: equipmentName, product: null, datasheetPath: null, found: false }
      const path = String(product.datasheet_path).trim()
      const { data: signed, error: signedError } = await supabase.storage.from("product-datasheets").createSignedUrl(path, 60)
      const found = !signedError && Boolean(signed?.signedUrl)
      return {
        type: component.key,
        equipment: equipmentName,
        product: product.name,
        datasheetPath: path,
        found,
      }
    }))

    const found = results.filter(item => item.found).map(item => item.type)
    const missing = results.filter(item => !item.found).map(item => item.type)
    const status = found.length === 0 ? "Incomplete" : found.length === required.length ? "Complete" : "In Progress"
    const result = { status, required: required.map(item => item.key), found, missing, components: results }
    const checkedAt = new Date().toISOString()
    const next = { ...saved, Proposal: { ...(saved.Proposal || {}), CC6: status }, _automatic: { ...automatic, CC6: { status, signature, checked_at: checkedAt, result } } }
    const { error: saveError } = await supabase.from("deals").update({ homeshield_mcs_document_status: next }).eq("id", dealId)
    if (saveError) throw saveError
    return json(res, 200, { ...result, cached: false, checked_at: checkedAt })
  } catch (error) {
    console.error("Homeshield MCS product datasheet check failed:", error)
    return json(res, 500, { error: "Unable to check product datasheets." })
  }
}
