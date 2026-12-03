import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import * as tus from "tus-js-client"
import {
  ArrowLeft,
  Save,
  CalendarDays,
  MapPin,
  ExternalLink,
  FileUp,
  Trash2,
  LoaderCircle,
} from "lucide-react"

import { supabase } from "../lib/supabase"
import SurveyProgressBar from "../components/SurveyProgressBar"
import EPVSCalculator from "../EPVSCalculator"
import { RebuildCumulativeContract, GenerateSolarContract } from "../contracts/GenerateSolarContract"

const surveyPhotoSectionGroups = [
  { title: "Property & installation", sections: ["Front of Property", "Rear of Property", "Side of Property", "Proposed Canopy Location"] },
  { title: "Electrical & battery", sections: ["Close Up of Consumer Unit", "Close Up of Electricity Meter", "Close Up of Cut Out", "Wide Of Consumer Unit", "Internal DC Route", "External DC Route", "Existing EV Charger", "High Electrical Usage Items"] },
  { title: "Roof & solar panels", sections: ["Loft Roof Truss", "Proposed Panel Layout", "Alternative Roof Elevations", "Existing Solar Equipment", "Shading Issues"] },
  { title: "Measurements & access", sections: ["Loft Access Point", "Proposed Inverter Location", "Proposed Battery Location"] },
]

function formatDate(value) {
  if (!value) return "—"

  const text = String(value).slice(0, 10)
  const parts = text.split("-")

  if (parts.length !== 3) return value

  const [year, month, day] = parts
  return `${day}/${month}/${year}`
}

function CustomerDetail({
  deal,
  onBack,
  onUpdated,
  onOpenAppointment,
  permissionLevel = 1,
}) {
  const [salesperson, setSalesperson] = useState(
    deal?.salesperson || ""
  )

  const [address, setAddress] = useState(
    deal?.address || ""
  )

  const [postcode, setPostcode] = useState(
    deal?.postcode || ""
  )

  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState("")
  const [documents, setDocuments] = useState([])
  const [epvsStatus, setEpvsStatus] = useState("")
  const [surveyProgress, setSurveyProgress] = useState(["outstanding", "outstanding", "outstanding", "outstanding"])
  const [documentsLoading, setDocumentsLoading] = useState(false)
  const [openingContract, setOpeningContract] = useState(false)
  const [contractFiles, setContractFiles] = useState([])
  const [contractFilesLoading, setContractFilesLoading] = useState(false)
  const [contractFileTypeFilter, setContractFileTypeFilter] = useState("All")
  const [uploadingCategory, setUploadingCategory] = useState("")
  const [videoUploadProgress, setVideoUploadProgress] = useState(0)
  const [videoUploadStatus, setVideoUploadStatus] = useState("")
  const documentFileInputs = useRef({})
  const documentUploadPromiseRef = useRef(null)
  const videoUploadActiveRef = useRef(false)
  const checklistAutosaveTimerRef = useRef(null)
  const checklistSavePromiseRef = useRef(null)
  const checklistSavePendingRef = useRef(false)
  const [checklistAutosaveRevision, setChecklistAutosaveRevision] = useState(0)
  const [documentError, setDocumentError] = useState("")
  const [documentNotice, setDocumentNotice] = useState("")
  const [openingDocument, setOpeningDocument] = useState("")
  const [activeTab, setActiveTab] = useState("details")
  const [cvfCurrent, setCvfCurrent] = useState(deal?.current_epvs_calculation || null)
  const [cvfUpdated, setCvfUpdated] = useState(deal?.updated_epvs_calculation || null)
  const [cvfCustomerName, setCvfCustomerName] = useState(deal?.customer_name || "")
  const [cvfCustomerAddress, setCvfCustomerAddress] = useState(deal?.address || "")
  const [cvfCustomerPostcode, setCvfCustomerPostcode] = useState(deal?.postcode || "")
  const [cvfDraftData, setCvfDraftData] = useState(null)
  const cvfSaveActionRef = useRef(null)
  // Keep the save callback in a ref rather than React state. This prevents
  // React from ever interpreting a registered function as a state updater.
  const registerCvfSaveAction = useCallback(action => {
    cvfSaveActionRef.current = action
  }, [])
  const [cvfAppointmentCalculation, setCvfAppointmentCalculation] = useState(null)
  const [cvfRefreshing, setCvfRefreshing] = useState(false)
  const [generatingCvfPdf, setGeneratingCvfPdf] = useState(false)
  const [savingCvfCustomer, setSavingCvfCustomer] = useState(false)
  const [cvfCustomerSaved, setCvfCustomerSaved] = useState(false)

  // Payment details belong to the original appointment EPVS record. Load that
  // snapshot separately and use it only as a fallback behind the updated CVF
  // calculation, so the latest variation design remains authoritative.
  useEffect(() => {
    let active = true
    const appointmentRowId = String(deal?.appointment_row_id || "").trim()
    setCvfAppointmentCalculation(null)
    if (!appointmentRowId) return () => { active = false }

    supabase
      .from("appointments")
      .select("epvs_calculation")
      .eq("appointment_row_id", appointmentRowId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) throw error
        if (active) setCvfAppointmentCalculation(data?.epvs_calculation || null)
      })
      .catch(error => {
        console.error("Unable to load original appointment EPVS payment details:", error)
      })

    return () => { active = false }
  }, [deal?.appointment_row_id])

  // Keep the editor inputs stable while the parent receives live draft
  // updates. Recreating these objects on every render caused EPVSCalculator's
  // initialisation effect to reset its state after each keystroke.
  const cvfCalculationForEditor = useMemo(() => {
    const original = cvfAppointmentCalculation || {}
    const updated = cvfUpdated || {}
    return {
      ...original,
      ...updated,
      data: {
        ...(original?.data || {}),
        ...(updated?.data || {}),
      },
    }
  }, [cvfAppointmentCalculation, cvfUpdated])

  const cvfEditorAppointment = useMemo(
    () => ({
      ...deal,
      appointment_row_id: null,
      epvs_calculation: cvfCalculationForEditor,
    }),
    [deal, cvfCalculationForEditor]
  )
  const [cvfMessage, setCvfMessage] = useState("")
  const [cvfError, setCvfError] = useState("")
  const [surveyAnswers, setSurveyAnswers] = useState({})
  const [surveySaving, setSurveySaving] = useState(false)
  const [surveyAnswersLoaded, setSurveyAnswersLoaded] = useState(false)
  const [surveySection, setSurveySection] = useState("Front of Property")
  const [pendingSurveyPhotos, setPendingSurveyPhotos] = useState([])
  const [expandedSurveySection, setExpandedSurveySection] = useState("Property & installation")
  const [surveyPhotosExpanded, setSurveyPhotosExpanded] = useState(false)
  const [generatingSurvey, setGeneratingSurvey] = useState(false)
  async function saveCvfCustomerInformation() {
    if (!deal?.id || savingCvfCustomer) return
    const customerName = String(cvfCustomerName || "").trim()
    const customerAddress = String(cvfCustomerAddress || "").trim()
    const customerPostcode = String(cvfCustomerPostcode || "").trim()
    if (!customerName || !customerAddress || !customerPostcode) {
      setCvfError("Complete the customer name, address and postcode before saving.")
      return
    }
    setSavingCvfCustomer(true)
    setCvfCustomerSaved(false)
    setCvfError("")
    try {
      const { data: updatedDeal, error } = await supabase
        .from("deals")
        .update({
          customer_name: customerName,
          address: customerAddress,
          postcode: customerPostcode,
        })
        .eq("id", deal.id)
        .select("*")
        .single()
      if (error) throw error
      onUpdated?.(updatedDeal)
      setCvfCustomerSaved(true)
    } catch (error) {
      console.error("Save CVF customer information failed:", error)
      setCvfError(error?.message || "Unable to save customer information to the deal.")
    } finally {
      setSavingCvfCustomer(false)
    }
  }

  async function generateCvfPdf() {
    if (!cvfUpdated?.data || !cvfUpdated?.results || !cvfUpdated?.thirtyYearProjection) {
      setCvfError("Save a complete updated EPVS calculation before generating the CVF.")
      return
    }
    if (!deal?.appointment_row_id) {
      setCvfError("This deal has no linked appointment, so the original contract details cannot be retrieved.")
      return
    }
    if (!cvfCurrent?.data) {
      setCvfError("The original Current EPVS calculation is missing. The CVF cannot safely compare the revised design.")
      return
    }
    setGeneratingCvfPdf(true)
    setCvfError("")
    setCvfMessage("")
    try {
      const { data: appointment, error: appointmentError } = await supabase
        .from("appointments").select("*")
        .eq("appointment_row_id", deal.appointment_row_id).maybeSingle()
      if (appointmentError) throw appointmentError
      if (!appointment) throw new Error("The original appointment could not be loaded.")
      const customerName = String(cvfCustomerName || "").trim()
      const customerAddress = String(cvfCustomerAddress || "").trim()
      const customerPostcode = String(cvfCustomerPostcode || "").trim()
      if (!customerName || !customerAddress || !customerPostcode) {
        throw new Error("Complete the customer name, address and postcode before generating the CVF.")
      }
      const { error: customerUpdateError } = await supabase
        .from("deals")
        .update({ customer_name: customerName, address: customerAddress, postcode: customerPostcode })
        .eq("id", deal.id)
      if (customerUpdateError) throw customerUpdateError
      const variation = {
        customerName,
        customerAddress,
        customerPostcode,
        address: [customerAddress, customerPostcode].filter(Boolean).join(", "),
        contractNumber: deal.contract_number || appointment.contract_number,
        rows: cvfChangeRows.map(row => ({ label: row.label, before: row.before, after: row.after, category: row.category })),
      }
      const result = await GenerateSolarContract({ appointment, epvsOverride: cvfUpdated, variation, previewOnly: true, soldDate: deal.sale_date })
      if (!result?.blob || !result?.fileName) throw new Error("The CVF PDF could not be generated.")
      const contractNumber = String(deal.contract_number || appointment.contract_number || "Solar").replace(/[^a-zA-Z0-9_-]/g, "-")
      const folder = `cvf-pdfs/${appointment.appointment_row_id}`
      const { data: existingCvfFiles, error: listCvfError } = await supabase.storage.from("signatures").list(folder, { limit: 100 })
      if (listCvfError) throw new Error(`Unable to list previous CVFs: ${listCvfError.message}`)
      const cvfPrefix = `${contractNumber} - Contract Variation`
      const matchingFiles = (existingCvfFiles || []).filter(file =>
        file.name === `${contractNumber}-Contract-Variation.pdf` ||
        file.name.startsWith(`${contractNumber}-Contract-Variation-`) ||
        file.name.startsWith(`${cvfPrefix} `) && / \d{3}\.pdf$/.test(file.name)
      )
      const numberedFiles = matchingFiles
        .map(file => ({ file, match: file.name.match(/ - Contract Variation (\d{3})\.pdf$/) }))
        .filter(item => item.match)
        .sort((a, b) => Number(b.match[1]) - Number(a.match[1]))
      const legacyFiles = matchingFiles
        .filter(file => !numberedFiles.some(item => item.file.name === file.name))
        .sort((a, b) => b.name.localeCompare(a.name))
      const previousCvf = numberedFiles[0]?.file || legacyFiles[0] || null
      const highestSequence = numberedFiles.reduce((highest, item) => Math.max(highest, Number(item.match[1]) || 0), 0)
      const sequence = String(highestSequence + 1).padStart(3, "0")
      let cumulativeCvfBlob = result.blob
      if (previousCvf) {
        const previousPath = `${folder}/${previousCvf.name}`
        const { data: existingCvfFile, error: existingCvfError } = await supabase.storage.from("signatures").download(previousPath)
        if (existingCvfError || !existingCvfFile) {
          throw new Error(`Unable to load the previous CVF: ${existingCvfError?.message || "File not found"}`)
        }
        const previousBytes = new Uint8Array(await existingCvfFile.arrayBuffer())
        const manifestPath = `${previousPath}.metadata.json`
        const { data: previousManifestFile, error: previousManifestError } = await supabase.storage.from("signatures").download(manifestPath)
        let previousPageMetadata = null
        if (!previousManifestError && previousManifestFile) {
          try {
            previousPageMetadata = JSON.parse(await previousManifestFile.text())
          } catch {
            throw new Error("The previous CVF page manifest is invalid. Please remove the incomplete test CVF and generate a fresh first CVF.")
          }
        }
        const refreshedPdfBytes = new Uint8Array(await result.blob.arrayBuffer())
        const cumulativeBytes = await RebuildCumulativeContract(refreshedPdfBytes, previousBytes, result.contractPageCount, result.cvfPageCount, previousPageMetadata)
        cumulativeCvfBlob = new Blob([cumulativeBytes], { type: "application/pdf" })
      }
      const fileName = `${cvfPrefix} ${sequence}.pdf`
      const storagePath = `${folder}/${fileName}`
      const { error: uploadError } = await supabase.storage.from("signatures").upload(storagePath, cumulativeCvfBlob, {
        contentType: "application/pdf",
        cacheControl: "60",
        upsert: false,
      })
      if (uploadError) throw new Error(`CVF PDF upload failed: ${uploadError.message}`)
      // Store page boundaries separately from PDF metadata. This manifest is
      // the authoritative index for the next cumulative rebuild.
      const manifest = {
        version: 1,
        contractPageCount: result.contractPageCount,
        cvfPageCount: previousCvf ? undefined : result.cvfPageCount,
      }
      if (previousCvf) {
        const previousManifestPath = `${folder}/${previousCvf.name}.metadata.json`
        const { data: previousManifestFile } = await supabase.storage.from("signatures").download(previousManifestPath)
        if (previousManifestFile) {
          try {
            const previousManifest = JSON.parse(await previousManifestFile.text())
            manifest.cvfPageCount = Number(previousManifest.cvfPageCount) + Number(result.cvfPageCount)
          } catch {}
        } else {
          // Rebuild has already validated the legacy PDF metadata if no
          // sidecar was available; read its resulting total from the PDF.
          const cumulativeBytes = new Uint8Array(await cumulativeCvfBlob.arrayBuffer())
          const { PDFDocument } = await import("pdf-lib")
          const cumulativeDocument = await PDFDocument.load(cumulativeBytes)
          const keywords = cumulativeDocument.getKeywords()
          const keywordList = Array.isArray(keywords) ? keywords : String(keywords || "").split(",")
          const marker = keywordList.map(value => String(value).trim()).find(value => /^Homeshield CVF pages:\s*\d+$/i.test(value))
          manifest.cvfPageCount = Number(marker?.match(/\d+/)?.[0])
        }
      }
      if (!Number.isInteger(manifest.cvfPageCount) || manifest.cvfPageCount < 1) {
        throw new Error("Unable to record the cumulative CVF page boundaries.")
      }
      const { error: manifestError } = await supabase.storage.from("signatures").upload(`${storagePath}.metadata.json`, new Blob([JSON.stringify(manifest)], { type: "application/json" }), {
        contentType: "application/json",
        cacheControl: "60",
        upsert: true,
      })
      if (manifestError) throw new Error(`CVF page manifest upload failed: ${manifestError.message}`)
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData?.session?.access_token
      if (!accessToken) throw new Error("Please sign in again before syncing the CVF to Pipedrive.")
      const response = await fetch("/api/deals/save-cvf", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ deal_id: deal.id, file_name: fileName, storage_path: storagePath }),
      })
      const responseText = await response.text()
      let saved = {}
      try { saved = responseText ? JSON.parse(responseText) : {} } catch { saved = {} }
      if (!response.ok || !saved.success) {
        throw new Error(saved.error || `CVF saved to Storage, but Pipedrive sync failed (HTTP ${response.status}). ${responseText.slice(0, 300)}`)
      }
      if (!saved.current_epvs_promoted) throw new Error("The CVF was saved, but the current EPVS baseline was not promoted.")
      setCvfCurrent(cvfUpdated)
      await loadContractFiles()
      // The parent update handler expects the refreshed deal object. Calling
      // it without an argument clears the selected deal and can crash App.
      onUpdated?.({
        ...deal,
        customer_name: customerName,
        address: customerAddress,
        postcode: customerPostcode,
      })
      const url = URL.createObjectURL(cumulativeCvfBlob)
      const link = window.document.createElement("a")
      link.href = url
      link.download = fileName
      window.document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setCvfMessage("CVF saved to Contract Files, synced to Pipedrive, and moved to On Hold. Its Updated EPVS JSON is now the Current EPVS baseline for the next variation.")
    } catch (error) {
      console.error("CVF PDF generation failed:", error)
      setCvfError(error?.message || "Unable to generate the contract variation PDF.")
    } finally {
      setGeneratingCvfPdf(false)
    }
  }

  const refreshCvfFromOpenSolar = async () => {
    const projectId = String(deal?.open_solar_id || "").trim()
    if (!deal?.id || !projectId) {
      setCvfError("This deal does not have an OpenSolar project linked.")
      return
    }
    setCvfRefreshing(true)
    setCvfError("")
    setCvfMessage("")
    try {
      const { data, error } = await supabase.functions.invoke("opensolar-design", {
        body: { projectId, dealId: deal.id },
      })
      if (error) throw error
      if (!data?.success) throw new Error(data?.error || "OpenSolar refresh failed.")
      const { data: latest, error: readError } = await supabase
        .from("deals")
        .select("current_epvs_calculation,original_epvs_calculation,updated_epvs_calculation")
        .eq("id", deal.id)
        .single()
      if (readError) throw readError
      setCvfCurrent(latest.current_epvs_calculation || latest.original_epvs_calculation || null)
      setCvfUpdated(latest.updated_epvs_calculation || null)
      setCvfMessage(`OpenSolar design refreshed successfully · ${data.arrays?.length || 0} roof arrays imported.`)
      onUpdated?.()
    } catch (error) {
      console.error("CVF OpenSolar refresh failed:", error)
      setCvfError(error?.message || "Unable to refresh the OpenSolar design.")
    } finally {
      setCvfRefreshing(false)
    }
  }

  // The CVF comparison is strictly Current EPVS versus Updated EPVS.
  // Do not fall back to the appointment calculation: these deal-level JSON
  // fields are being introduced and will be populated for deals going forward.
  const cvfCurrentData = cvfCurrent?.data || {}
  const cvfUpdatedData = cvfUpdated?.data || {}
  const cvfCurrentArrays = Array.isArray(cvfCurrentData.arrays) ? cvfCurrentData.arrays : []
  const cvfUpdatedArrays = Array.isArray(cvfUpdatedData.arrays) ? cvfUpdatedData.arrays : []
  const cvfNumber = value => Number(value || 0)
  const cvfPanelCount = data => (Array.isArray(data?.arrays) ? data.arrays : []).reduce((sum, item) => sum + cvfNumber(item?.panelCount), 0)
  const cvfSystemSize = data => (Array.isArray(data?.arrays) ? data.arrays : []).reduce((sum, item) => sum + cvfNumber(item?.panelCount) * cvfNumber(item?.panelWattage) / 1000, 0)
  // The nested OpenSolar hardware snapshot is refreshed with each design
  // import. The top-level hardware object can be an older copied snapshot,
  // so prefer the nested OpenSolar values when both are present.
  const cvfHardware = data => data?.openSolar?.hardware || data?.hardware || {}
  const cvfHardwareLabel = (items, key) => (Array.isArray(items) ? items : []).map(item => [item?.manufacturer, item?.model].filter(Boolean).join(" ")).filter(Boolean).join(", ") || "Not specified"
  const cvfChanged = (a, b) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)
  // The comparison is deliberately between the two persisted deal JSONs.
  // Do not use transient calculator form state here: it can briefly be empty
  // while the editor hydrates and incorrectly show zeros / "Not set".
  // Saving the calculator updates cvfUpdated, which refreshes this comparison.
  const cvfDraft = cvfUpdatedData
  const cvfFormatMoney = value => value === "" || value == null ? "Not set" : new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 2 }).format(Number(value) || 0)
  const cvfFormatNumber = (value, suffix = "") => value === "" || value == null ? "Not set" : `${Number(value).toLocaleString("en-GB", { maximumFractionDigits: 2 })}${suffix}`
  const cvfHardwareDetails = data => cvfHardware(data)
  const cvfFirstHardware = (data, key) => (Array.isArray(cvfHardwareDetails(data)?.[key]) ? cvfHardwareDetails(data)[key][0] : null)
  // OpenSolar stores the authoritative module wattage on each roof array.
  // Hardware snapshots can omit capacity (or retain an old value), so use the
  // first valid array wattage before falling back to the hardware/top-level fields.
  const cvfPanelWattage = data => {
    const arrayWattage = (Array.isArray(data?.arrays) ? data.arrays : [])
      .map(item => cvfNumber(item?.panelWattage ?? item?.panel_wattage))
      .find(value => Number.isFinite(value) && value > 0)
    const panel = cvfFirstHardware(data, "panels")
    const fallback = cvfNumber(panel?.capacity ?? panel?.wattage ?? panel?.power ?? data?.panelWattage ?? data?.panel_wattage)
    return arrayWattage || (fallback > 0 ? fallback : null)
  }
  const cvfChangeRows = (() => {
    const rows = []
    const add = (label, before, after, formatter = value => value == null || value === "" ? "Not set" : String(value), category = "System Design") => {
      const normalise = value => value == null || value === "" ? "" : String(value).trim()
      if (normalise(before) !== normalise(after)) rows.push({ label, before: formatter(before), after: formatter(after), category })
    }
    add("Customer name", deal?.customer_name || "", cvfCustomerName, value => value || "Not set", "Customer Information")
    add("Address", deal?.address || "", cvfCustomerAddress, value => value || "Not set", "Customer Information")
    add("Postcode", deal?.postcode || "", cvfCustomerPostcode, value => value || "Not set", "Customer Information")
    const beforeArrays = cvfCurrentData.arrays || []
    const afterArrays = cvfDraft.arrays || []
    const beforePanels = beforeArrays.reduce((sum, item) => sum + cvfNumber(item?.panelCount), 0)
    const afterPanels = afterArrays.reduce((sum, item) => sum + cvfNumber(item?.panelCount), 0)
    const beforeSize = cvfSystemSize(cvfCurrentData)
    const afterSize = cvfSystemSize(cvfDraft)
    add("Solar panels", beforePanels, afterPanels, value => cvfFormatNumber(value, " panels"), "System Design")
    add("Solar system size", beforeSize.toFixed(2), afterSize.toFixed(2), value => cvfFormatNumber(value, " kWp"), "System Design")
    const arrayLayout = arrays => (Array.isArray(arrays) ? arrays : [])
      .filter(item => cvfNumber(item?.panelCount) > 0)
      .map((item, index) => {
        const irradiance = item?.irradiance == null || item.irradiance === ""
          ? "Not set"
          : cvfFormatNumber(item.irradiance, " Kk")
        const shadeFactor = item?.shading == null || item.shading === ""
          ? "Not set"
          : cvfFormatNumber(item.shading)
        return `Array ${index + 1}: ${item.panelCount} × ${item.panelWattage}W, ${item.orientation}°, ${item.pitch}° pitch, Irradiance: ${irradiance}, Shade factor: ${shadeFactor}`
      })
      .join("\n")
    add("Roof array layout", arrayLayout(beforeArrays), arrayLayout(afterArrays), value => value || "No panels", "System Design")
    const beforePanel = cvfFirstHardware(cvfCurrentData, "panels")
    const afterPanel = cvfFirstHardware(cvfDraft, "panels")
    add("Solar panel", beforePanel ? [beforePanel.manufacturer, beforePanel.model].filter(Boolean).join(" ") : cvfCurrentData.panelModel || "", afterPanel ? [afterPanel.manufacturer, afterPanel.model].filter(Boolean).join(" ") : cvfDraft.panelModel || "", value => value || "Not specified", "System Design")
    add("Panel wattage", cvfPanelWattage(cvfCurrentData), cvfPanelWattage(cvfDraft), value => cvfFormatNumber(value, " W"), "System Design")
    add("Panel quantity", beforePanel?.quantity || beforePanels, afterPanel?.quantity || afterPanels, value => cvfFormatNumber(value, " panels"), "System Design")
    const beforeBattery = cvfFirstHardware(cvfCurrentData, "batteries")
    const afterBattery = cvfFirstHardware(cvfDraft, "batteries")
    add("Battery", beforeBattery?.model || "", afterBattery?.model || "", value => value || "None", "System Design")
    add("Battery capacity", beforeBattery ? Number(beforeBattery.capacity || 0) * Number(beforeBattery.quantity || 1) : 0, afterBattery ? Number(afterBattery.capacity || 0) * Number(afterBattery.quantity || 1) : 0, value => cvfFormatNumber(value, " kWh"), "System Design")
    const beforeInverter = cvfFirstHardware(cvfCurrentData, "inverters")
    const afterInverter = cvfFirstHardware(cvfDraft, "inverters")
    add("Inverter", beforeInverter?.model || "", afterInverter?.model || "", value => value || "None", "System Design")
    add("Inverter capacity", beforeInverter ? Number(beforeInverter.capacity || 0) * Number(beforeInverter.quantity || 1) : cvfCurrentData.inverterCapacity, afterInverter ? Number(afterInverter.capacity || 0) * Number(afterInverter.quantity || 1) : cvfDraft.inverterCapacity, value => cvfFormatNumber(value, " kW"), "System Design")
    add("System cost", cvfCurrentData.systemCost, cvfDraft.systemCost, cvfFormatMoney, "Payment Information")
    add("Deposit", cvfCurrentData.deposit, cvfDraft.deposit, cvfFormatMoney, "Payment Information")
    add("Admin fee", cvfCurrentData.adminFee, cvfDraft.adminFee, cvfFormatMoney, "Payment Information")
    add("Total contract value", cvfCurrentData.totalContractValue, cvfDraft.totalContractValue, cvfFormatMoney, "Payment Information")
    add("Payment method", cvfCurrentData.paymentMethod, cvfDraft.paymentMethod, value => value || "Not set", "Payment Information")
    add("Finance term", cvfCurrentData.financeTerm, cvfDraft.financeTerm, value => value ? `${value} years` : "Not set", "Payment Information")
    add("Finance APR", cvfCurrentData.financeRate, cvfDraft.financeRate, value => value == null || value === "" ? "Not set" : `${value}%`, "Payment Information")
    // Energy snapshots may be stored in the grouped currentEnergy object
    // or in the legacy flat fields. Read both so edits are compared against
    // the agreed baseline even when it was saved using the newer JSON shape.
    const currentEnergy = cvfCurrentData.currentEnergy || {}
    const draftEnergy = cvfDraft.currentEnergy || {}
    const energyValue = (energy, flatData, key) =>
      energy?.[key] ?? flatData?.[key]
    add("Annual electricity consumption", energyValue(currentEnergy, cvfCurrentData, "annualConsumption"), energyValue(draftEnergy, cvfDraft, "annualConsumption"), value => cvfFormatNumber(value, " kWh"), "Current Energy")
    add("Import rate", energyValue(currentEnergy, cvfCurrentData, "importRate"), energyValue(draftEnergy, cvfDraft, "importRate"), value => cvfFormatNumber(value, "p/kWh"), "Current Energy")
    add("Export rate", energyValue(currentEnergy, cvfCurrentData, "exportRate"), energyValue(draftEnergy, cvfDraft, "exportRate"), value => cvfFormatNumber(value, "p/kWh"), "Current Energy")
    add("Standing charge", energyValue(currentEnergy, cvfCurrentData, "standingCharge"), energyValue(draftEnergy, cvfDraft, "standingCharge"), value => cvfFormatNumber(value, "p/day"), "Current Energy")
    add("Existing solar PV", energyValue(currentEnergy, cvfCurrentData, "existingSolar"), energyValue(draftEnergy, cvfDraft, "existingSolar"), value => value ? "Yes" : "No", "Current Energy")
    // EPVS output metrics are compared independently from the design and
    // payment inputs, using the results stored in each EPVS JSON snapshot.
    const beforeResults = cvfCurrent?.results || {}
    const afterResults = cvfUpdated?.results || {}
    const resultRows = [
      ["Annual generation", "generation", value => cvfFormatNumber(value, " kWh")],
      ["Annual electricity export", "exportKwh", value => cvfFormatNumber(value, " kWh")],
      ["First year total benefit", "annualSaving", cvfFormatMoney],
    ]
    resultRows.forEach(([label, key, formatter]) =>
      add(label, beforeResults[key], afterResults[key], formatter, "EPVS Calculations")
    )

    // Match the green Payback Period card in ThirtyYearBreakdown exactly:
    // it uses the selected average-inflation scenario, sums all projected
    // payments, then finds the first year cumulative benefit covers them.
    const cardPaybackPeriod = snapshot => {
      const projection = snapshot?.thirtyYearProjection?.scenarios?.averageInflation
      const projectionRows = Array.isArray(projection?.rows) ? projection.rows : []
      if (!projectionRows.length) return null
      const totalPayments = projectionRows.reduce(
        (total, row) => total + Number(row?.yearlyPayment || 0),
        0
      )
      let cumulativeBenefit = 0
      for (const row of projectionRows) {
        const annualBenefit = [
          "solarBenefit",
          "batterySelfConsumptionBenefit",
          "forceChargeBenefit",
          "exportBenefit",
        ].reduce((total, key) => total + Number(row?.[key] ?? row?.model?.[key] ?? 0), 0)
        cumulativeBenefit += annualBenefit
        if (totalPayments + cumulativeBenefit >= 0) return Number(row?.year || 0) || null
      }
      return null
    }
    const beforePayback = cardPaybackPeriod(cvfCurrent)
    const afterPayback = cardPaybackPeriod(cvfUpdated)
    add(
      "Payback Period",
      beforePayback,
      afterPayback,
      value => value == null ? "Not achieved" : cvfFormatNumber(value, " years"),
      "EPVS Calculations"
    )
    return rows
  })()
  const cvfChangeGroups = [
    "Customer Information",
    "Current Energy",
    "System Design",
    "Payment Information",
    "EPVS Calculations",
  ].map(category => ({
    category,
    rows: cvfChangeRows.filter(row => row.category === category),
  }))

  const surveyQuestions = [
    ["Is this home in a listed building or in a conservation area?", "listed_conservation"], ["Is it a suspended or concrete floor?", "floor_type"], ["Where is the main fusebox located?", "fusebox_location"], ["How far is the fusebox from the intended fit location of the battery/inverter?", "fusebox_distance"], ["How long is the DC run?", "dc_run"], ["Where will the battery/inverter be located?", "inverter_location"], ["Is the battery/inverter being installed on the south facing wall?", "south_wall"], ["Is a canopy or a fireproof encasement being fitted?", "canopy_fireproof"], ["What type of external walls are there?", "external_walls"], ["Building Width", "building_width"], ["Building Height", "building_height"], ["Height of roof from loft-hatch", "roof_height_loft"], ["Roof Tile Type", "roof_tile_type"], ["Condition of Roof", "roof_condition"], ["Shading Issues", "shading_issues"], ["Roof Obstructions", "roof_obstructions"], ["Any Access Issues", "access_issues"], ["Can scaffolding be erected?", "scaffolding"], ["Does customer Wi-Fi reach the battery/inverter?", "wifi_reach"], ["What is the size of the cut out switch?", "cutout_size"], ["What is the customer’s MPAN number?", "mpan"], ["Are there any high energy appliances?", "high_energy_appliances"], ["Is there sufficient loft access?", "loft_access"], ["Does the customer consent to Copex/trunking around the building? (If loft access is insufficient)", "copex_consent"], ["Does the customer have an existing solar system?", "existing_solar"], ["How many panels? (And their output)", "existing_panels"], ["Type & Size of Inverter", "existing_inverter"]
  ]
  const surveyQuestionGroups = [
    { title: "Property & installation", icon: "house", keys: ["listed_conservation", "floor_type", "external_walls", "inverter_location", "south_wall", "canopy_fireproof"] },
    { title: "Electrical & battery", icon: "zap", keys: ["fusebox_location", "fusebox_distance", "dc_run", "wifi_reach", "cutout_size", "mpan", "high_energy_appliances"] },
    { title: "Roof & solar panels", icon: "sun", keys: ["roof_tile_type", "roof_condition", "shading_issues", "roof_obstructions", "existing_solar", "existing_panels", "existing_inverter"] },
    { title: "Measurements & access", icon: "ruler", keys: ["building_width", "building_height", "roof_height_loft", "access_issues", "scaffolding", "loft_access", "copex_consent"] },
  ]
  const answeredSurveyCount = surveyQuestions.filter(([, key]) => String(surveyAnswers[key] || "").trim()).length
  const surveyCompletion = Math.round((answeredSurveyCount / surveyQuestions.length) * 100)
  const surveyPhotoSections = ["Front of Property", "Rear of Property", "Side of Property", "Close Up of Consumer Unit", "Close Up of Electricity Meter", "Close Up of Cut Out", "Wide Of Consumer Unit", "Loft Access Point", "Loft Roof Truss", "Internal DC Route", "External DC Route", "Proposed Inverter Location", "Proposed Battery Location", "Proposed Canopy Location", "Proposed Panel Layout", "Alternative Roof Elevations", "Existing Solar Equipment", "Existing EV Charger", "High Electrical Usage Items", "Shading Issues"]
  const documentCategories = [
    { key: "survey_video", label: "1. Survey Video", accept: "video/*", multiple: false, hint: "Common video formats. Maximum 500 MB per file." },
    { key: "survey_photos", label: "Survey Checklist & Photos", accept: "image/jpeg,image/png,image/webp", multiple: true, hint: "Complete the checklist below and upload labelled survey photos here. Generate the combined survey PDF when finished." },
    { key: "electricity_bill_epvs_waiver", label: "2. Electricity Bill", accept: "application/pdf,image/jpeg,image/png,image/webp", multiple: true, hint: "Upload a PDF or image. Bill and waiver can be attached separately." },
  ]

  function openLinkedAppointment() {
    const appointmentRowId = String(deal?.appointment_row_id || "").trim()
    if (!appointmentRowId) {
      setMessage("This deal does not have a linked appointment_row_id.")
      return
    }
    onOpenAppointment?.({
      appointment_row_id: appointmentRowId,
      _loadFullAppointment: true,
    })
  }

  async function loadDocuments() {
    if (!deal?.id || !supabase) return
    setDocumentsLoading(true)
    setDocumentError("")
    try {
      const { data, error } = await supabase.from("deal_documents").select("*").eq("deal_id", deal.id).order("created_at", { ascending: false })
      if (error) throw error
      setDocuments(data || [])
      const [{ data: surveyDocs, error: surveyDocsError }, { data: surveyAnswerRow, error: surveyAnswerError }] = await Promise.all([
        supabase.from("deal_documents").select("category,survey_section").eq("deal_id", deal.id),
        supabase.from("deal_survey_answers").select("answers").eq("deal_id", deal.id).maybeSingle(),
      ])
      if (surveyDocsError) throw surveyDocsError
      if (surveyAnswerError) throw surveyAnswerError
      const docRows = surveyDocs || []
      const answerValues = Object.values(surveyAnswerRow?.answers || {})
      const answeredCount = answerValues.filter(value => String(value ?? "").trim()).length
      const photoSections = ["Front of Property", "Rear of Property", "Side of Property", "Close Up of Consumer Unit", "Close Up of Electricity Meter", "Close Up of Cut Out", "Wide Of Consumer Unit", "Loft Access Point", "Loft Roof Truss", "Internal DC Route", "External DC Route", "Proposed Inverter Location", "Proposed Battery Location", "Proposed Canopy Location", "Proposed Panel Layout", "Alternative Roof Elevations", "Existing Solar Equipment", "Existing EV Charger", "High Electrical Usage Items", "Shading Issues"]
      const savedPhotoSections = new Set(docRows.filter(doc => doc.category === "survey_photos").map(doc => doc.survey_section || "Front of Property"))
      const photoCount = docRows.filter(doc => doc.category === "survey_photos").length
      setSurveyProgress([
        docRows.some(doc => doc.category === "survey_video") ? "complete" : "outstanding",
        docRows.some(doc => doc.category === "electricity_bill_epvs_waiver") ? "complete" : "outstanding",
        answeredCount >= 27 ? "complete" : answeredCount > 0 ? "in-progress" : "outstanding",
        photoSections.every(section => savedPhotoSections.has(section)) ? "complete" : photoCount > 0 ? "in-progress" : "outstanding",
      ])
      const { data: epvsData, error: epvsError } = await supabase.from("epvs_submissions").select("status,updated_at,created_at").eq("linked_deal_id", deal.id).order("updated_at", { ascending: false }).limit(1).maybeSingle()
      if (epvsError) throw epvsError
      setEpvsStatus(String(epvsData?.status || "Not Submitted"))
      const { data: surveyData, error: surveyError } = await supabase.from("deal_survey_answers").select("answers").eq("deal_id", deal.id).maybeSingle()
      if (surveyError) throw surveyError
      setSurveyAnswers({ ...(surveyData?.answers || {}), mpan: String(surveyData?.answers?.mpan || deal?.mpan || "") })
      setSurveyAnswersLoaded(true)
    } catch (err) {
      console.error("Unable to load deal documents:", err)
      setDocumentError(err?.message || "Unable to load deal documents.")
    } finally { setDocumentsLoading(false) }
  }

  useEffect(() => {
    setDocuments([])
    setSurveyAnswersLoaded(false)
    setDocumentNotice("")
    loadDocuments()
  }, [deal?.id])

  async function loadContractFiles() {
    if (!deal?.appointment_row_id || !supabase) {
      setContractFiles([])
      return
    }
    setContractFilesLoading(true)
    try {
      const appointmentId = deal.appointment_row_id
      const folders = [
        { label: "Contract", bucket: "signatures", folder: `contract-pdfs/${appointmentId}` },
        { label: "CVF", bucket: "signatures", folder: `cvf-pdfs/${appointmentId}` },
        { label: "ECOF", bucket: "signatures", folder: `ecof-pdfs/${appointmentId}` },
        { label: "Overstay", bucket: "overstay-forms", folder: appointmentId },
      ]
      const results = await Promise.all(folders.map(async item => {
        const { data, error } = await supabase.storage.from(item.bucket).list(item.folder, { limit: 100 })
        if (error) throw error
        return (data || [])
          .filter(file => file?.name && !file.name.startsWith(".") && file.name.toLowerCase().endsWith(".pdf"))
          .map(file => ({ ...file, label: item.label, bucket: item.bucket, storagePath: `${item.folder}/${file.name}` }))
      }))
      setContractFiles(results.flat().sort((a, b) => {
        const dateA = new Date(a.created_at || a.updated_at || 0).getTime()
        const dateB = new Date(b.created_at || b.updated_at || 0).getTime()
        return dateB - dateA || b.name.localeCompare(a.name)
      }))
    } catch (error) {
      console.error("Unable to load linked appointment PDFs:", error)
      setDocumentError(error?.message || "Unable to load linked appointment PDFs.")
      setContractFiles([])
    } finally {
      setContractFilesLoading(false)
    }
  }

  useEffect(() => {
    setContractFiles([])
    loadContractFiles()
  }, [deal?.id, deal?.appointment_row_id])

  useEffect(() => {
    if (!deal?.id || !surveyAnswersLoaded) return
    // If the checklist changes during a video transfer, queue the save. Do
    // not issue a database request alongside the video upload.
    if (videoUploadActiveRef.current) {
      checklistSavePendingRef.current = true
      return
    }
    checklistSavePendingRef.current = false
    if (checklistAutosaveTimerRef.current) clearTimeout(checklistAutosaveTimerRef.current)
    checklistAutosaveTimerRef.current = setTimeout(async () => {
      checklistAutosaveTimerRef.current = null
      if (videoUploadActiveRef.current) return
      setSurveySaving(true)
      setDocumentError("")
      const savePromise = (async () => {
        const { data: userData } = await supabase.auth.getUser()
        const answersToSave = { ...surveyAnswers, mpan: String(surveyAnswers.mpan || "").trim() }
        const { error } = await supabase.from("deal_survey_answers").upsert({
          deal_id: deal.id,
          answers: answersToSave,
          updated_by: userData?.user?.id || null,
          updated_at: new Date().toISOString(),
        }, { onConflict: "deal_id" })
        if (error) throw error
        const { error: dealMpanError } = await supabase.from("deals").update({
          mpan: answersToSave.mpan || null,
        }).eq("id", deal.id)
        if (dealMpanError) throw dealMpanError
      })()
      checklistSavePromiseRef.current = savePromise
      try {
        await savePromise
        if (!videoUploadActiveRef.current) setDocumentNotice("Checklist answers saved automatically.")
      } catch (error) {
        if (!videoUploadActiveRef.current) setDocumentError(error?.message || "Unable to save checklist answers.")
      } finally {
        if (checklistSavePromiseRef.current === savePromise) checklistSavePromiseRef.current = null
        setSurveySaving(false)
      }
    }, 700)
    return () => {
      if (checklistAutosaveTimerRef.current) clearTimeout(checklistAutosaveTimerRef.current)
      checklistAutosaveTimerRef.current = null
    }
  }, [surveyAnswers, surveyAnswersLoaded, deal?.id, checklistAutosaveRevision])

  async function uploadDocuments(category, fileList) {
    const files = Array.from(fileList || [])
    if (!files.length || !deal?.id) return
    // Lock autosaving synchronously before React can schedule another
    // checklist write. Finish any write already in flight before starting
    // the video transfer, so the two operations never compete on mobile.
    if (category === "survey_video") {
      videoUploadActiveRef.current = true
      if (checklistAutosaveTimerRef.current) clearTimeout(checklistAutosaveTimerRef.current)
      checklistAutosaveTimerRef.current = null
    }
    setUploadingCategory(category)
    setDocumentError("")
    setDocumentNotice("")
    let uploadedCount = 0
    try {
      // Video transfer is independent of checklist persistence. A checklist
      // upsert already in flight may finish in the background; it must never
      // gate, pause, or restart the TUS video upload. New autosaves are held
      // until the video upload has finished by videoUploadActiveRef.
      for (const file of files) {
        if (file.size > (category === "survey_video" ? 500 : 250) * 1024 * 1024) throw new Error(`"${file.name}" exceeds the ${category === "survey_video" ? "500 MB" : "250 MB"} upload limit.`)
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-140) || "upload"
        const path = `${deal.id}/${category}/${Date.now()}-${Math.random().toString(36).slice(2, 9)}-${safeName}`
        if (category === "survey_video") {
          const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
          if (sessionError) throw sessionError
          const accessToken = sessionData?.session?.access_token
          if (!accessToken) throw new Error("Your session has expired. Please sign in again.")
          setVideoUploadProgress(0)
          setVideoUploadStatus("Starting resumable upload…")
          await new Promise((resolve, reject) => {
            const upload = new tus.Upload(file, {
              endpoint: supabase.supabaseUrl.replace(/\/+$/, "") + "/storage/v1/upload/resumable",
              retryDelays: [0, 3000, 5000, 10000, 20000],
              chunkSize: 6 * 1024 * 1024,
              uploadDataDuringCreation: true,
              removeFingerprintOnSuccess: true,
              headers: { authorization: "Bearer " + accessToken, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
              metadata: { bucketName: "deal-documents", objectName: path, contentType: file.type || "application/octet-stream", cacheControl: "3600" },
              onError: error => {
                const response = error?.originalResponse
                const status = response?.getStatus?.()
                const body = response?.getBody?.()
                const detail = [
                  error?.message || "Resumable upload failed",
                  status ? `HTTP ${status}` : "",
                  body ? String(body).slice(0, 1200) : "",
                ].filter(Boolean).join(" — ")
                console.error("Survey video TUS upload failed", {
                  message: error?.message,
                  status,
                  body,
                  fileName: file.name,
                  fileSize: file.size,
                  uploadedBytes: upload?.offset,
                })
                reject(new Error(detail))
              },
              onProgress: (bytesUploaded, bytesTotal) => {
                const percent = bytesTotal ? Math.min(100, Math.round((bytesUploaded / bytesTotal) * 100)) : 0
                setVideoUploadProgress(percent)
                setVideoUploadStatus("Uploading video… " + percent + "%")
              },
              onSuccess: () => { setVideoUploadProgress(100); setVideoUploadStatus("Upload complete. Saving video details…"); resolve() },
            })
            upload.start()
          })
        } else {
          const { error: uploadError } = await supabase.storage.from("deal-documents").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false })
          if (uploadError) throw uploadError
        }
        const { data: userData } = await supabase.auth.getUser()
        const { data: savedDocument, error: metadataError } = await supabase.from("deal_documents").insert({
          deal_id: deal.id, category, survey_section: category === "survey_photos" ? surveySection : null, file_name: file.name, storage_path: path,
          mime_type: file.type || null, file_size: file.size, uploaded_by: userData?.user?.id || null,
        }).select("id").single()
        if (metadataError) {
          await supabase.storage.from("deal-documents").remove([path])
          throw metadataError
        }
        if (category === "survey_video" || category === "electricity_bill_epvs_waiver") {
          const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
          if (sessionError) throw sessionError
          const response = await fetch(category === "survey_video" ? "/api/deals/sync-survey-video" : "/api/deals/sync-solar-bill", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${sessionData?.session?.access_token || ""}`,
            },
            body: JSON.stringify({ deal_id: deal.id, document_id: savedDocument.id }),
          })
          const syncResult = await response.json().catch(() => ({}))
          if (!response.ok || !syncResult.success) {
            throw new Error(`${category === "survey_video" ? "Video" : "Bill"} uploaded to the CRM, but Pipedrive sync failed: ${syncResult.error || "Unknown error"}`)
          }
        }

        uploadedCount += 1
      }
      setDocumentNotice(`${uploadedCount} file${uploadedCount === 1 ? "" : "s"} uploaded successfully.`)
      await loadDocuments()
    } catch (err) {
      console.error("Unable to upload deal documents:", err)
      // Reload first: loadDocuments clears the document error at its start,
      // so setting the upload error before reloading silently hid the cause.
      await loadDocuments()
      setDocumentError(err?.message || "Unable to upload file. Please try again.")
    } finally {
      if (category === "survey_video") {
        videoUploadActiveRef.current = false
        // Only flush checklist edits queued during a successful video transfer.
        // On failure, wait for the next checklist edit so autosave cannot look
        // like it interrupted the failed upload.
        if (uploadedCount > 0 && checklistSavePendingRef.current) {
          checklistSavePendingRef.current = false
          setChecklistAutosaveRevision(value => value + 1)
        }
      }
      setUploadingCategory("")
      setVideoUploadProgress(0)
      setVideoUploadStatus("")
    }
  }

  async function uploadSurveyPhotos(files, section) {
    const selectedFiles = Array.from(files || [])
    if (!selectedFiles.length || !deal?.id) return
    const existingSectionPhoto = documents.some(document => document.category === "survey_photos" && document.survey_section === section)
    if (existingSectionPhoto) {
      setDocumentError("This section already has a photo. Delete it before uploading a replacement.")
      return
    }
    if (selectedFiles.length > 1) {
      setDocumentError("Only one photo can be uploaded per survey section. Please select a single photo.")
      return
    }
    setUploadingCategory("survey_photos")
    setDocumentError("")
    setDocumentNotice("")
    let uploadedCount = 0
    try {
      const { data: userData } = await supabase.auth.getUser()
      for (const file of selectedFiles) {
        if (file.size > 250 * 1024 * 1024) throw new Error('"' + file.name + '" exceeds the 250 MB upload limit.')
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-140) || "survey-photo"
        const path = deal.id + "/survey_photos/" + Date.now() + "-" + Math.random().toString(36).slice(2, 9) + "-" + safeName
        const { error: uploadError } = await supabase.storage.from("deal-documents").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false })
        if (uploadError) throw uploadError
        const { error: metadataError } = await supabase.from("deal_documents").insert({
          deal_id: deal.id, category: "survey_photos", survey_section: section, file_name: file.name,
          storage_path: path, mime_type: file.type || null, file_size: file.size, uploaded_by: userData?.user?.id || null,
        })
        if (metadataError) {
          await supabase.storage.from("deal-documents").remove([path])
          throw metadataError
        }
        uploadedCount += 1
      }
      await loadDocuments()
      setDocumentNotice(uploadedCount + " photo" + (uploadedCount === 1 ? "" : "s") + " uploaded and saved automatically.")
    } catch (error) {
      console.error("Unable to upload survey photos:", error)
      setDocumentError(error?.message || "Unable to upload survey photos. Please try again.")
      await loadDocuments()
    } finally {
      setUploadingCategory("")
    }
  }

  async function saveSurveyAnswers() {
    setSurveySaving(true); setDocumentError("");
    try { const { data: u } = await supabase.auth.getUser(); const answersToSave = { ...surveyAnswers, mpan: String(surveyAnswers.mpan || "").trim() }; const { error } = await supabase.from("deal_survey_answers").upsert({ deal_id: deal.id, answers: answersToSave, updated_by: u?.user?.id || null, updated_at: new Date().toISOString() }, { onConflict: "deal_id" }); if (error) throw error; const { error: dealError } = await supabase.from("deals").update({ mpan: answersToSave.mpan || null }).eq("id", deal.id); if (dealError) throw dealError; setDocumentNotice("Survey checklist saved and MPAN updated on the deal."); }
    catch (e) { setDocumentError(e?.message || "Unable to save survey checklist."); } finally { setSurveySaving(false); }
  }
  async function generateSurveyPdf() {
    setGeneratingSurvey(true); setDocumentError(""); setDocumentNotice("");
    try {
      const { data: userData } = await supabase.auth.getUser()
      const answersToSave = { ...surveyAnswers, mpan: String(surveyAnswers.mpan || "").trim() }
      const { error: answersError } = await supabase.from("deal_survey_answers").upsert({ deal_id: deal.id, answers: answersToSave, updated_by: userData?.user?.id || null, updated_at: new Date().toISOString() }, { onConflict: "deal_id" })
      if (answersError) throw answersError
      const { error: dealMpanError } = await supabase.from("deals").update({ mpan: answersToSave.mpan || null }).eq("id", deal.id)
      if (dealMpanError) throw dealMpanError
      const newlySavedPhotos = []
      for (const item of pendingSurveyPhotos) {
        if (item.file.size > 250 * 1024 * 1024) throw new Error(`"${item.file.name}" exceeds the 250 MB upload limit.`)
        const safeName = item.file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-140) || "survey-photo"
        const path = `${deal.id}/survey_photos/${Date.now()}-${Math.random().toString(36).slice(2, 9)}-${safeName}`
        const { error: photoUploadError } = await supabase.storage.from("deal-documents").upload(path, item.file, { contentType: item.file.type || "application/octet-stream", upsert: false })
        if (photoUploadError) throw photoUploadError
        const { data: photoRow, error: photoMetaError } = await supabase.from("deal_documents").insert({ deal_id: deal.id, category: "survey_photos", survey_section: item.section, file_name: item.file.name, storage_path: path, mime_type: item.file.type || null, file_size: item.file.size, uploaded_by: userData?.user?.id || null }).select().single()
        if (photoMetaError) { await supabase.storage.from("deal-documents").remove([path]); throw photoMetaError }
        newlySavedPhotos.push(photoRow)
      }
      const { jsPDF } = await import("jspdf"); const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" }); const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight(), m = 14;
      const header = (title) => { pdf.setFillColor(0,45,73); pdf.rect(0,0,pw,18,"F"); pdf.setTextColor(255,255,255); pdf.setFont("helvetica","bold"); pdf.setFontSize(12); pdf.text(title,m,11.5); pdf.setTextColor(30,41,59); };
      header("Homeshield Solar Survey Checklist & Photos"); pdf.setFontSize(9); pdf.setFont("helvetica","bold"); pdf.text("Customer: " + (deal.customer_name || "—"),m,27); pdf.setFont("helvetica","normal"); pdf.text("Contract: " + (deal.contract_number || "—"),m,33); pdf.text("Address: " + ([deal.address,deal.postcode].filter(Boolean).join(", ") || "—"),m,39,{maxWidth:pw-2*m});
      const gap=8,cw=(pw-2*m-gap)/2,rows=Math.ceil(surveyQuestions.length/2),heights=surveyQuestions.map(([q,k])=>Math.max(13,pdf.splitTextToSize(q,cw-4).length*3.7+pdf.splitTextToSize(String(surveyAnswers[k]||"—"),cw-4).length*3.7+5));let y=49;
      for(let i=0;i<rows;i++){const h=Math.max(heights[i]||13,heights[i+rows]||13);for(let col=0;col<2;col++){const idx=col===0?i:i+rows;if(idx>=surveyQuestions.length)continue;const [q,k]=surveyQuestions[idx],x=m+col*(cw+gap);if(y+h>ph-12){pdf.addPage();header("Homeshield Solar Survey Checklist (continued)");y=27;}pdf.setDrawColor(215,222,230);pdf.setFillColor(248,250,252);pdf.roundedRect(x,y,cw,h,1,1,"FD");pdf.setFont("helvetica","bold");pdf.setFontSize(7.5);const ql=pdf.splitTextToSize(q,cw-4);pdf.text(ql,x+2,y+4);pdf.setFont("helvetica","normal");pdf.setFontSize(8);pdf.text(pdf.splitTextToSize(String(surveyAnswers[k]||"—"),cw-4),x+2,y+4+ql.length*3.7);}y+=h+2;}
      const photos=[...documents.filter(d=>d.category==="survey_photos"),...newlySavedPhotos];
      const missingSurveyPhotos=[];
      for(const section of surveyPhotoSections){pdf.addPage();header(section);const files=photos.filter(d=>(d.survey_section||"Front of Property")===section);if(!files.length){pdf.setFontSize(10);pdf.setTextColor(120,130,140);pdf.text("No photos uploaded for this section.",m,30);continue;}let py=25;for(const doc of files){const {data,error}=await supabase.storage.from("deal-documents").download(doc.storage_path);if(error){missingSurveyPhotos.push(doc.file_name||doc.storage_path);pdf.setFont("helvetica","bold");pdf.setFontSize(9);pdf.setTextColor(180,55,55);pdf.text((doc.file_name||"Survey photo")+" — file unavailable in storage",m,py+4,{maxWidth:pw-2*m});pdf.setTextColor(30,41,59);py+=12;continue;}const url=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(data)});const dim=await new Promise((res,rej)=>{const im=new Image();im.onload=()=>res({w:im.width,h:im.height,image:im});im.onerror=rej;im.src=url});const maxW=pw-2*m,maxH=ph-44,s=Math.min(maxW/dim.w,maxH/dim.h);if(py+dim.h*s+10>ph-12){pdf.addPage();header(section+" (continued)");py=25;}pdf.setFont("helvetica","bold");pdf.setFontSize(9);pdf.text(doc.file_name,m,py+4,{maxWidth:maxW});py+=7;const maxImageDimension=2000,imageScale=Math.min(1,maxImageDimension/Math.max(dim.w,dim.h)),canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(dim.w*imageScale));canvas.height=Math.max(1,Math.round(dim.h*imageScale));const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Could not prepare a survey photo for the PDF.");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(dim.image,0,0,canvas.width,canvas.height);const imageData=canvas.toDataURL("image/jpeg",0.76);pdf.addImage(imageData,"JPEG",m,py,dim.w*s,dim.h*s,undefined,"FAST");py+=dim.h*s+10;}}
      const blob=pdf.output("blob");if(blob.size>450*1024*1024)throw new Error("The generated survey PDF is still too large to upload (over 450 MB). Please reduce the number or size of photos and generate it again.");const path=deal.id+"/survey_pdf/"+Date.now()+"-survey-photos.pdf";const {error:upErr}=await supabase.storage.from("deal-documents").upload(path,blob,{contentType:"application/pdf",upsert:false});if(upErr)throw upErr;const {data:u}=await supabase.auth.getUser();const {data:pdfDocument,error:metaErr}=await supabase.from("deal_documents").insert({deal_id:deal.id,category:"survey_pdf",file_name:"Survey Photos.pdf",storage_path:path,mime_type:"application/pdf",file_size:blob.size,uploaded_by:u?.user?.id||null}).select("id").single();if(metaErr||!pdfDocument?.id){await supabase.storage.from("deal-documents").remove([path]);throw metaErr||new Error("Survey PDF was saved but its document record could not be retrieved.");}setPendingSurveyPhotos([]);await loadDocuments();
      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const syncResponse = await fetch("/api/deals/sync-survey-photos", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionData?.session?.access_token || ""}` },
          body: JSON.stringify({ deal_id: deal.id, document_id: pdfDocument.id }),
        })
        const syncResult = await syncResponse.json().catch(() => ({}))
        if (!syncResponse.ok || !syncResult.success) throw new Error(syncResult.error || "PDF saved, but its URL could not be synced to Pipedrive.")
        setDocumentNotice('Checklist and photos saved. Survey PDF generated and URL synced to Pipedrive field "Survey: Photos".'+(missingSurveyPhotos.length?` ${missingSurveyPhotos.length} photo file(s) were unavailable and are marked in the PDF: ${missingSurveyPhotos.join(", ")}.`:""))
      } catch (syncError) {
        setDocumentNotice("Survey PDF generated and saved to Deal documents, but Pipedrive URL sync failed.")
        setDocumentError(syncError?.message || "Unable to sync Survey: Photos to Pipedrive.")
      }
    }catch(e){console.error("Survey PDF generation failed",e);setDocumentError(e?.message||"Unable to generate survey PDF.");}finally{setGeneratingSurvey(false);}
  }
  async function syncSurveyVideo(document, options = {}) {
    setOpeningDocument(document.id)
    if (!options.quietSuccess) { setDocumentError(""); setDocumentNotice("") }
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const response = await fetch("/api/deals/sync-survey-video", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionData?.session?.access_token || ""}`,
        },
        body: JSON.stringify({ deal_id: deal.id, document_id: document.id }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || !result.success) throw new Error(result.error || "Unable to sync survey video to Pipedrive.")
      if (!options.quietSuccess) setDocumentNotice('Survey video link synced to Pipedrive field "Survey: File".')
    } catch (error) {
      setDocumentError(error?.message || "Unable to sync survey video to Pipedrive.")
    } finally {
      setOpeningDocument("")
    }
  }

  async function openContractFile(contractFile) {
    setOpeningContract(true)
    setDocumentError("")
    try {
      const { data, error } = await supabase.storage.from(contractFile.bucket || "signatures").createSignedUrl(contractFile.storagePath, 60)
      if (error) throw error
      if (!data?.signedUrl) throw new Error("Could not create a secure link to this PDF.")
      window.open(data.signedUrl, "_blank", "noopener,noreferrer")
    } catch (err) {
      console.error("Unable to open digital contract:", err)
      setDocumentError(err?.message || "Unable to open digital contract.")
    } finally {
      setOpeningContract(false)
    }
  }

  async function openDocument(document) {
    setOpeningDocument(document.id)
    setDocumentError("")
    try {
      const { data, error } = await supabase.storage.from("deal-documents").createSignedUrl(document.storage_path, 60)
      if (error) throw error
      if (!data?.signedUrl) throw new Error("Could not create a secure file link.")
      window.open(data.signedUrl, "_blank", "noopener,noreferrer")
    } catch (err) {
      console.error("Unable to open deal document:", err)
      setDocumentError(err?.message || "Unable to open file.")
    } finally { setOpeningDocument("") }
  }

  async function downloadCvfDocument(document) {
    setOpeningDocument(document.id)
    setDocumentError("")
    try {
      const { data, error } = await supabase.storage.from("deal-documents").download(document.storage_path)
      if (error) throw error
      if (!data) throw new Error("The CVF PDF could not be downloaded.")
      const url = URL.createObjectURL(data)
      const link = window.document.createElement("a")
      link.href = url
      link.download = document.file_name || "Contract-Variation.pdf"
      window.document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (error) {
      console.error("Unable to download CVF PDF:", error)
      setDocumentError(error?.message || "Unable to download CVF PDF.")
    } finally {
      setOpeningDocument("")
    }
  }

  async function deleteDocument(document) {
    if (!window.confirm(`Delete "${document.file_name}"? This cannot be undone.`)) return
    setDocumentError("")
    setDocumentNotice("")
    try {
      const { error: storageError } = await supabase.storage.from("deal-documents").remove([document.storage_path])
      if (storageError) throw storageError
      const { error: metadataError } = await supabase.from("deal_documents").delete().eq("id", document.id)
      if (metadataError) throw metadataError
      setDocuments(current => current.filter(item => item.id !== document.id))
      setDocumentNotice("File deleted.")
    } catch (err) {
      console.error("Unable to delete deal document:", err)
      setDocumentError(err?.message || "Unable to delete file.")
    }
  }

  useEffect(() => {
    if (!deal) return

    setSalesperson(deal.salesperson || "")
    setAddress(deal.address || "")
    setPostcode(deal.postcode || "")
    setMessage("")
  }, [deal])

  if (!deal) {
    return null
  }

  const fullAddress = [
    address.trim(),
    postcode.trim(),
  ]
    .filter(Boolean)
    .join(", ")

  const mapsUrl = fullAddress
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        fullAddress
      )}`
    : null

  async function handleSave() {
    // Saving the deal calls onUpdated, which can refresh the parent view.
    // Wait for an in-flight document upload (including metadata/Pipedrive sync)
    // so that the page cannot be refreshed while a survey video is uploading.
    if (documentUploadPromiseRef.current) {
      setMessage("Please wait — the survey video is finishing its upload before changes are saved.")
      await documentUploadPromiseRef.current
      documentUploadPromiseRef.current = null
    }
    setSaving(true)
    setMessage("")

    try {
      const updatedValues = {
        salesperson: salesperson.trim(),
        address: address.trim(),
        postcode: postcode.trim(),
      }

      const { error } = await supabase
        .from("deals")
        .update(updatedValues)
        .eq("id", deal.id)

      if (error) {
        throw error
      }

      const updatedDeal = {
        ...deal,
        ...updatedValues,
      }

      if (onUpdated) {
        onUpdated(updatedDeal)
      }

      setMessage(
        "Changes saved successfully."
      )
    } catch (error) {
      console.error(
        "Error saving deal:",
        error
      )

      setMessage(
        error?.message ||
          "Unable to save changes."
      )
    } finally {
      setSaving(false)
    }
  }

  const pipedriveStage = String(deal?.pipedrive_stage || "").trim() || "—"
  const isSolarDeal = String(deal?.contract_number || "").trim().toUpperCase().startsWith("S") || /solar/i.test(String(deal?.product || deal?.pipedrive_data?.product || ""))
  const canAccessCvf = Number(permissionLevel) > 1

  useEffect(() => {
    if (!canAccessCvf && activeTab === "cvf") setActiveTab("details")
  }, [canAccessCvf, activeTab])


  return (
    <section>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "20px",
        }}
      >
        <button
          type="button"
          onClick={onBack}
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            border: 0,
            background: "transparent",
            padding: 0,
            cursor: "pointer",
            color: "#666",
            fontSize: "12px",
          }}
        >
          <ArrowLeft size={16} />
          Back to Deals
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {deal?.appointment_row_id && <button
            type="button"
            onClick={openLinkedAppointment}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "7px",
              padding: "9px 14px",
              border: "1px solid #cbd5e1",
              borderRadius: "7px",
              background: "#fff",
              color: "#172554",
              fontSize: "11px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <CalendarDays size={15} />
            Open appointment
          </button>}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || Boolean(uploadingCategory)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "7px",
              padding: "9px 14px",
              border: 0,
              borderRadius: "7px",
              background: "#172554",
              color: "#fff",
              fontSize: "11px",
              fontWeight: 600,
              cursor: saving || uploadingCategory ? "wait" : "pointer",
              opacity: saving || uploadingCategory ? 0.6 : 1,
            }}
          >
            <Save size={15} />
            {saving ? "Saving..." : uploadingCategory === "survey_video" ? "Waiting for video…" : uploadingCategory ? "Waiting for upload…" : "Save changes"}
          </button>
        </div>
      </div>

      <div
        className="card"
        style={{
          marginBottom: "18px",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns:
              "minmax(260px, 0.8fr) minmax(450px, 1.7fr)",
            minHeight: "360px",
          }}
        >
          <div
            style={{
              padding: "30px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
            }}
          >
            <span
              style={{
                display: "block",
                fontSize: "10px",
                color: "#888",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                marginBottom: "8px",
              }}
            >
              Customer
            </span>

            <h1
              style={{
                margin: 0,
                fontSize: "26px",
                lineHeight: "1.2",
                color: "#222",
              }}
            >
              {deal.customer_name || "Unnamed customer"}
            </h1>

            <div
              style={{
                marginTop: "14px",
                display: "flex",
                alignItems: "center",
                gap: "7px",
              }}
            >
              <span style={{ fontSize: "11px", color: "#888" }}>
                Contract
              </span>
              <strong style={{ fontSize: "12px", color: "#444" }}>
                {deal.contract_number || "—"}
              </strong>
            </div>

            <div
              style={{
                marginTop: "12px",
                display: "flex",
                alignItems: "center",
                gap: "7px",
              }}
            >
              <span style={{ fontSize: "11px", color: "#888" }}>
                Pipedrive stage
              </span>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "5px 9px",
                  borderRadius: "6px",
                  background: "#eef6fb",
                  color: "#1676b8",
                  fontSize: "10px",
                  fontWeight: 700,
                }}
              >
                {pipedriveStage}
              </span>
            </div>

            {isSolarDeal && <div style={{ marginTop: "10px", display: "flex", alignItems: "flex-start", gap: "7px" }}>
              <span style={{ fontSize: "11px", color: "#888", paddingTop: 2, whiteSpace: "nowrap" }}>Survey progress</span>
              <div style={{ flex: 1, minWidth: 0, maxWidth: 300 }}><SurveyProgressBar progress={surveyProgress} compact /></div>
            </div>}

            {isSolarDeal && <div style={{ marginTop: "10px", display: "flex", alignItems: "center", gap: "7px" }}>
              <span style={{ fontSize: "11px", color: "#888" }}>EPVS status</span>
              <span style={{ display: "inline-flex", alignItems: "center", padding: "5px 9px", borderRadius: "6px", background: "#eef6fb", color: "#1676b8", fontSize: "10px", fontWeight: 700 }}>{epvsStatus || "Not Submitted"}</span>
            </div>}

            {fullAddress && (
              <div
                style={{
                  marginTop: "24px",
                  display: "flex",
                  gap: "9px",
                  alignItems: "flex-start",
                }}
              >
                <MapPin
                  size={17}
                  style={{
                    marginTop: "1px",
                    flexShrink: 0,
                    color: "#172554",
                  }}
                />
                <div>
                  <span
                    style={{
                      display: "block",
                      fontSize: "10px",
                      color: "#888",
                      textTransform: "uppercase",
                      letterSpacing: "0.05em",
                      marginBottom: "4px",
                    }}
                  >
                    Address
                  </span>
                  <span
                    style={{
                      display: "block",
                      fontSize: "12px",
                      color: "#444",
                      lineHeight: "1.5",
                    }}
                  >
                    {fullAddress}
                  </span>
                </div>
              </div>
            )}

            {mapsUrl && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  width: "fit-content",
                  marginTop: "22px",
                  padding: "8px 11px",
                  border: "1px solid #dddfe3",
                  borderRadius: "7px",
                  color: "#172554",
                  background: "#fff",
                  textDecoration: "none",
                  fontSize: "10px",
                  fontWeight: 600,
                }}
              >
                <MapPin size={13} />
                Open in Google Maps
                <ExternalLink size={12} />
              </a>
            )}
          </div>

          <div
            style={{
              minHeight: "360px",
              background: "#eef0f2",
            }}
          >
            {fullAddress ? (
              <iframe
                title="Customer location"
                src={`https://www.google.com/maps?q=${encodeURIComponent(
                  fullAddress
                )}&output=embed`}
                width="100%"
                height="100%"
                style={{
                  border: 0,
                  display: "block",
                  minHeight: "360px",
                }}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            ) : (
              <div
                style={{
                  height: "100%",
                  minHeight: "360px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#999",
                  fontSize: "12px",
                }}
              >
                <div style={{ textAlign: "center" }}>
                  <MapPin size={28} style={{ marginBottom: "8px" }} />
                  <div>No address available</div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div role="tablist" aria-label="Deal details tabs" style={{display:"flex",gap:6,borderBottom:"1px solid #dfe5eb",marginBottom:18,overflowX:"auto"}}>
        {[{key:"details",label:"Deal information"},{key:"survey",label:"Survey & Documents"},{key:"contracts",label:"Contract Files"},...(isSolarDeal && canAccessCvf?[{key:"cvf",label:"Contract Variations"}]:[])].map(tab => <button key={tab.key} type="button" role="tab" aria-selected={activeTab===tab.key} onClick={()=>setActiveTab(tab.key)} style={{flex:"0 0 auto",padding:"12px 16px",border:0,borderBottom:activeTab===tab.key?"3px solid #002d49":"3px solid transparent",marginBottom:-1,background:"transparent",color:activeTab===tab.key?"#002d49":"#64748b",fontSize:12,fontWeight:activeTab===tab.key?700:600,cursor:"pointer"}}>{tab.label}</button>)}
      </div>

      {activeTab === "cvf" && isSolarDeal && canAccessCvf && <div className="card" style={{ marginBottom: 18, padding: 18 }}>
        <div style={{ marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 18, color: "#10233f" }}>EPVS Calculator — Contract Variation</h2>
          <p style={{ margin: "5px 0 0", fontSize: 11, color: "#888" }}>Review and calculate the proposed variation using the latest updated EPVS calculation.</p>
        </div>
        {!deal.open_solar_id && <div style={{ marginBottom: 14, padding: 14, border: "1px solid #f1d3a5", borderRadius: 8, background: "#fff9ed", color: "#8a5a12", fontSize: 12 }}>No OpenSolar project ID is linked to this deal. Link the project on the appointment before importing a variation.</div>}
        {cvfError && <div role="alert" style={{ marginBottom: 12, padding: 11, borderRadius: 7, background: "#fff0f0", color: "#a33b3b", fontSize: 11 }}>{cvfError}</div>}
        {cvfMessage && <div style={{ marginBottom: 12, padding: 11, borderRadius: 7, background: "#eaf6ee", color: "#28734c", fontSize: 11 }}>{cvfMessage}</div>}
        <section aria-label="Changes being made" style={{ marginBottom: 16, padding: 14, border: "1px solid #dbe3ec", borderRadius: 10, background: "#fbfcfe" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: cvfChangeRows.length ? 10 : 0, flexWrap: "wrap" }}>
            <h3 style={{ margin: 0, color: "#10233f", fontSize: 14 }}>Changes being made</h3>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ color: "#64748b", fontSize: 11, fontWeight: 600 }}>
                {cvfChangeRows.length ? `${cvfChangeRows.length} change${cvfChangeRows.length === 1 ? "" : "s"}` : "No changes"}
              </span>
              <button
                type="button"
                onClick={() => cvfSaveActionRef.current?.()}
                style={{ padding: "8px 13px", border: 0, borderRadius: 7, background: "#172554", color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
              >
                Update Changes
              </button>
            </div>
          </div>
          {cvfChangeRows.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {cvfChangeGroups.filter(group => group.rows.length > 0).map(group => (
                <div key={group.category}>
                  <h4 style={{ margin: "4px 0 7px", color: "#172554", fontSize: 12, fontWeight: 750 }}>{group.category}</h4>
                  <div style={{ overflowX: "auto" }}>
                    <div style={{ minWidth: 420, display: "grid", gridTemplateColumns: "minmax(150px, 1.2fr) minmax(110px, 1fr) minmax(110px, 1fr)", fontSize: 11 }}>
                      <div style={{ padding: "8px 10px", color: "#64748b", fontWeight: 700, borderBottom: "1px solid #dfe6ed" }}>Item</div>
                      <div style={{ padding: "8px 10px", color: "#64748b", fontWeight: 700, borderBottom: "1px solid #dfe6ed" }}>Before</div>
                      <div style={{ padding: "8px 10px", color: "#64748b", fontWeight: 700, borderBottom: "1px solid #dfe6ed" }}>After</div>
                      {group.rows.map(row => (
                        <React.Fragment key={row.label}>
                          <div style={{ padding: "9px 10px", color: "#475569", fontWeight: 650, borderBottom: "1px solid #edf1f5" }}>{row.label}</div>
                          <div style={{ padding: "9px 10px", color: "#64748b", borderBottom: "1px solid #edf1f5", overflowWrap: "anywhere", whiteSpace: "pre-line" }}>{row.before}</div>
                          <div style={{ padding: "9px 10px", color: "#176b45", fontWeight: 650, borderBottom: "1px solid #edf1f5", overflowWrap: "anywhere", whiteSpace: "pre-line" }}>{row.after}</div>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ margin: "5px 0 0", color: "#64748b", fontSize: 12 }}>Changes will appear here as you edit the calculator.</p>
          )}
        </section>
<section aria-label="Customer Information" style={{ marginBottom: 16, padding: 14, border: "1px solid #dbe3ec", borderRadius: 10, background: "#fbfcfe" }}>
          <h3 style={{ margin: "0 0 12px", color: "#10233f", fontSize: 14 }}>Customer Information</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 5, color: "#475569", fontSize: 11, fontWeight: 650 }}>
              Customer name
              <input value={cvfCustomerName} onChange={event => setCvfCustomerName(event.target.value)} placeholder="Customer name" style={{ width: "100%", boxSizing: "border-box", padding: "9px 10px", border: "1px solid #cbd5e1", borderRadius: 7, fontSize: 12, color: "#10233f", background: "#fff" }} />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 5, color: "#475569", fontSize: 11, fontWeight: 650 }}>
              Address
              <input value={cvfCustomerAddress} onChange={event => setCvfCustomerAddress(event.target.value)} placeholder="Contract address" style={{ width: "100%", boxSizing: "border-box", padding: "9px 10px", border: "1px solid #cbd5e1", borderRadius: 7, fontSize: 12, color: "#10233f", background: "#fff" }} />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 5, color: "#475569", fontSize: 11, fontWeight: 650 }}>
              Postcode
              <input value={cvfCustomerPostcode} onChange={event => setCvfCustomerPostcode(event.target.value)} placeholder="Postcode" style={{ width: "100%", boxSizing: "border-box", padding: "9px 10px", border: "1px solid #cbd5e1", borderRadius: 7, fontSize: 12, color: "#10233f", background: "#fff" }} />
            </label>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
            <button type="button" onClick={saveCvfCustomerInformation} disabled={savingCvfCustomer} style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "8px 12px", border: 0, borderRadius: 7, background: "#172554", color: "#fff", fontSize: 11, fontWeight: 700, cursor: savingCvfCustomer ? "wait" : "pointer", opacity: savingCvfCustomer ? 0.6 : 1 }}>
              {savingCvfCustomer ? "Saving..." : "Save customer details"}
            </button>
            {cvfCustomerSaved && <span style={{ color: "#15803d", fontSize: 11, fontWeight: 600 }}>Saved to deal</span>}
          </div>
          <p style={{ margin: "9px 0 0", color: "#64748b", fontSize: 10 }}>Saving updates the customer name, address and postcode directly on this deal. Generating the CVF also saves these details.</p>
        </section>
        <EPVSCalculator
          key={`cvf-${deal.id}-${cvfUpdated?.savedAt || cvfUpdated?.importedAt || "empty"}-${cvfAppointmentCalculation?.savedAt || "appointment"}`}
          appointment={cvfEditorAppointment}
          dealId={deal.id}
          initialCalculation={cvfCalculationForEditor}
          onCalculationChange={setCvfDraftData}
          onCalculationSaved={(savedCalculation) => {
            setCvfUpdated(savedCalculation)
            setCvfDraftData(savedCalculation?.data || null)
          }}
          onRegisterSave={registerCvfSaveAction}
          permissionLevel={permissionLevel}
        />
        {!cvfUpdated && <div style={{ marginTop: 12, padding: 12, borderRadius: 8, background: "#f8fafc", color: "#64748b", fontSize: 11 }}>No updated EPVS calculation has been imported yet. Use “Get Current Design” in the OpenSolar system design section below to import the latest design into this CVF.</div>}
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
          <button type="button" onClick={generateCvfPdf} disabled={generatingCvfPdf || !cvfUpdated || !cvfCurrent} style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "10px 15px", border: 0, borderRadius: 7, background: "#172554", color: "#fff", fontSize: 12, fontWeight: 700, cursor: generatingCvfPdf ? "wait" : "pointer", opacity: generatingCvfPdf || !cvfUpdated || !cvfCurrent ? 0.55 : 1 }}>
            {generatingCvfPdf ? <LoaderCircle size={14} /> : <FileUp size={14} />}
            {generatingCvfPdf ? "Preparing CVF..." : "Download CVF PDF"}
          </button>
        </div>
        <div style={{ marginTop: 14, padding: 12, borderRadius: 8, background: "#fff8e8", color: "#805b16", fontSize: 11, lineHeight: 1.5 }}>Downloading a CVF creates a PDF on your device only. It does not update either EPVS calculation or save a document to the deal.</div>

      </div>}

      {activeTab === "contracts" && <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-head"><div><h2>Contract Files</h2><p>Contract, ECOF and Overstay PDFs linked to this appointment, newest first</p></div></div>
        <div style={{ padding: "0 20px 20px", display: "grid", gap: 0 }}>
          {!deal.appointment_row_id && <div style={{ padding: "12px 0", color: "#75818b", fontSize: 11 }}>This deal does not have a linked appointment.</div>}
          {deal.appointment_row_id && contractFilesLoading && <div style={{ padding: "12px 0", color: "#75818b", fontSize: 11 }}>Loading files…</div>}
          {deal.appointment_row_id && !contractFilesLoading && contractFiles.length === 0 && <div style={{ padding: "12px 0", color: "#75818b", fontSize: 11 }}>No contract, ECOF or Overstay PDFs found for this appointment.</div>}
          {deal.appointment_row_id && !contractFilesLoading && contractFiles.length > 0 && <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 12, padding: "0 0 10px" }}>
            <div style={{ fontSize: 10, color: "#75818b" }}>{contractFiles.filter(file => contractFileTypeFilter === "All" || file.label === contractFileTypeFilter).length} files</div>
            <select aria-label="Filter files by type" value={contractFileTypeFilter} onChange={event => setContractFileTypeFilter(event.target.value)} style={{ width: "auto", minWidth: 170, maxWidth: "100%", border: "1px solid #d7dee8", borderRadius: 6, padding: "7px 10px", background: "#fff", color: "#334155", fontSize: 10, fontWeight: 650 }}>
              <option value="All">All file types</option>
              <option value="Contract">Contract</option>
              <option value="CVF">CVF</option>
              <option value="ECOF">ECOF</option>
              <option value="Overstay">Overstay</option>
            </select>
          </div>}
          {contractFiles.length > 0 && contractFiles.filter(file => contractFileTypeFilter === "All" || file.label === contractFileTypeFilter).length === 0 && <div style={{ padding: "14px 0", color: "#75818b", fontSize: 11 }}>No {contractFileTypeFilter} PDFs found for this appointment.</div>}
          {contractFiles.filter(file => contractFileTypeFilter === "All" || file.label === contractFileTypeFilter).map((file, index, visibleFiles) => <div key={file.storagePath} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 0", borderBottom: index === visibleFiles.length - 1 ? 0 : "1px solid #edf0f2" }}>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: "#e8f1f8", color: "#17364b", display: "flex", alignItems: "center", justifyContent: "center", flex: "0 0 auto" }}><FileUp size={16}/></div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                <span style={{ flex: "0 0 auto", borderRadius: 4, padding: "2px 5px", background: "#eef3f7", color: "#526579", fontSize: 9, fontWeight: 750 }}>{file.label}</span>
                <div title={file.name} style={{ minWidth: 0, fontSize: 11, fontWeight: 650, color: "#263645", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file.name}</div>
              </div>
              <div style={{ marginTop: 4, fontSize: 9, color: "#89939c" }}>{file.created_at || file.updated_at ? new Date(file.created_at || file.updated_at).toLocaleString("en-GB") : "Date unavailable"}</div>
            </div>
            <button type="button" onClick={() => openContractFile(file)} disabled={openingContract} style={{ border: "1px solid #d7dee8", borderRadius: 6, padding: "7px 10px", background: "#fff", color: "#334155", fontSize: 10, fontWeight: 700, cursor: openingContract ? "wait" : "pointer", opacity: openingContract ? 0.6 : 1 }}>{openingContract ? "Opening…" : "Open"}</button>
          </div>)}
        </div>
      </div>}

      {activeTab === "survey" && <>
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-head"><div><h2>Solar Survey</h2><p>Upload and manage all solar survey information and supporting files</p></div></div>
        {(() => {
          const videoComplete = documents.some(document => document.category === "survey_video")
          const billComplete = documents.some(document => document.category === "electricity_bill_epvs_waiver")
          const answeredCount = surveyQuestions.filter(([, key]) => String(surveyAnswers[key] || "").trim()).length
          const checklistComplete = answeredCount === surveyQuestions.length
          const checklistStarted = answeredCount > 0
          const photoSectionsComplete = surveyPhotoSections.filter(section =>
            documents.some(document => document.category === "survey_photos" && document.survey_section === section) ||
            pendingSurveyPhotos.some(photo => photo.section === section)
          ).length
          const photosComplete = photoSectionsComplete === surveyPhotoSections.length
          const stages = [
            { label: "1. Survey Video", complete: videoComplete, partial: false },
            { label: "2. Electricity Bill", complete: billComplete, partial: false },
            { label: "3. Checklist", complete: checklistComplete, partial: checklistStarted },
            { label: "4. Photos", complete: photosComplete, partial: photoSectionsComplete > 0 },
          ]
          return <div aria-label="Solar survey progress" style={{ padding: "0 20px", marginTop: -4, marginBottom: 4 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>
              {stages.map(stage => {
                const color = stage.complete ? "#16845b" : stage.partial ? "#f59e0b" : "#e5eaf0"
                return <div key={stage.label} style={{ minWidth: 0 }}>
                  <div title={stage.label} style={{ height: 8, borderRadius: 99, background: color, transition: "background .2s" }} />
                  <div style={{ marginTop: 6, fontSize: 10, lineHeight: 1.35, color: stage.complete ? "#16845b" : stage.partial ? "#b86a00" : "#64748b", fontWeight: stage.complete || stage.partial ? 600 : 500, overflowWrap: "anywhere" }}>{stage.label}</div>
                </div>
              })}
            </div>
          </div>
        })()}
        <div style={{ padding: "0 20px 20px", display: "grid", gap: 16 }}>
          {documentError && <div role="alert" style={{ padding: "10px 12px", borderRadius: 7, background: "#fff0f0", color: "#a33b3b", fontSize: 11 }}>{documentError}</div>}
          {documentNotice && <div role="status" style={{ padding: "10px 12px", borderRadius: 7, background: "#e8f4ed", color: "#28734c", fontSize: 11 }}>{documentNotice}</div>}
            <>
                    <div style={{ display: "grid", gap: 8, paddingTop: 0 }}>
          {documentCategories.filter(category => category.key !== "survey_photos").map(category => {
            const categoryDocuments = documents.filter(document => document.category === category.key)
            const busy = uploadingCategory === category.key
            return <><div key={category.key} style={{ border: "1px solid #e1e6eb", borderRadius: 9, overflow: "hidden", background: "#fff" }}>
              <div style={{ minHeight: 60, boxSizing: "border-box", padding: "12px 14px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, background: "#fff", borderBottom: "1px solid #edf0f2" }}>
                {category.key === "survey_photos" && <select value={surveySection} onChange={e=>setSurveySection(e.target.value)} style={{maxWidth:220,padding:"7px 8px",border:"1px solid #d7dee8",borderRadius:6,background:"#fff",fontSize:10}}>{surveyPhotoSections.map(section=><option key={section} value={section}>{section}</option>)}</select>}
                <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}><span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 30, height: 30, flex: "0 0 auto", borderRadius: 8, background: "#e8eef4", color: "#17364b", fontSize: 12, fontWeight: 700 }}>{category.key === "survey_video" ? "1" : "2"}</span><div style={{ minWidth: 0 }}><div style={{ fontSize: 12, fontWeight: 700, color: "#263645" }}>{category.label.replace(/^\d+\.\s*/, "")}</div><div style={{ marginTop: 4, fontSize: 10, color: "#75818b" }}>{category.hint}</div></div></div>
                {(category.key === "survey_video" || category.key === "electricity_bill_epvs_waiver") && categoryDocuments.length > 0 ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1, justifyContent: "flex-end" }}>
                    <div style={{ minWidth: 0, flex: 1, textAlign: "right" }}>
                      <div title={categoryDocuments[0].file_name} style={{ fontSize: 11, fontWeight: 600, color: "#263645", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{categoryDocuments[0].file_name}</div>
                      <div style={{ marginTop: 3, fontSize: 9, color: "#89939c" }}>{categoryDocuments[0].file_size ? (categoryDocuments[0].file_size >= 1048576 ? `${(categoryDocuments[0].file_size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(categoryDocuments[0].file_size / 1024))} KB`) : "Size unknown"} · {categoryDocuments[0].created_at ? new Date(categoryDocuments[0].created_at).toLocaleString("en-GB") : ""}</div>
                    </div>
                    <button type="button" onClick={() => openDocument(categoryDocuments[0])} disabled={openingDocument === categoryDocuments[0].id} style={{ border: "1px solid #d7dee8", borderRadius: 6, padding: "7px 9px", background: "#fff", color: "#334155", fontSize: 10, cursor: "pointer" }}>{openingDocument === categoryDocuments[0].id ? "Working…" : "Open"}</button>
                    {Number(permissionLevel) >= 4 && <button type="button" onClick={() => deleteDocument(categoryDocuments[0])} aria-label={`Delete ${categoryDocuments[0].file_name}`} style={{ border: "1px solid #f0d4d4", borderRadius: 6, padding: 7, background: "#fff", color: "#a33b3b", cursor: "pointer" }}><Trash2 size={14} /></button>}
                  </div>
                ) : (
                  <div style={{ flex: "0 0 auto", display: "inline-flex", alignItems: "center", gap: 7 }}>
                    <label style={{ position: "relative", overflow: "hidden", border: 0, display: "inline-flex", alignItems: "center", gap: 7, padding: "8px 11px", borderRadius: 7, background: busy ? "#e2e8f0" : "#002d49", color: busy ? "#64748b" : "#fff", fontSize: 10, fontWeight: 700, cursor: busy ? "wait" : "pointer", opacity: busy ? .7 : 1, pointerEvents: busy ? "none" : "auto", WebkitTapHighlightColor: "transparent" }}>
                      {busy ? <LoaderCircle size={14} /> : <FileUp size={14} />}{busy ? "Uploading…" : "Upload"}
                      <input ref={element => { documentFileInputs.current[category.key] = element }} type="file" accept={category.accept} multiple={category.multiple} disabled={Boolean(uploadingCategory)} onClick={event => event.stopPropagation()} onChange={event => { event.stopPropagation(); const selectedFiles = event.target.files; const task = uploadDocuments(category.key, selectedFiles); documentUploadPromiseRef.current = task; task.finally(() => { if (documentUploadPromiseRef.current === task) documentUploadPromiseRef.current = null }); event.target.value = "" }} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer" }} />
                    </label>
                  </div>
                )}
              </div>
              {category.key === "survey_video" && busy && <div style={{ padding: "10px 14px 12px", borderTop: "1px solid #edf0f2" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 6, color: "#31536a", fontSize: 10 }}><span>{videoUploadStatus || "Preparing video upload…"}</span><strong>{videoUploadProgress}%</strong></div>
                <div style={{ height: 6, overflow: "hidden", borderRadius: 999, background: "#e7edf2" }}><div style={{ width: videoUploadProgress + "%", height: "100%", borderRadius: 999, background: "#16865b", transition: "width 180ms ease" }} /></div>
                <div style={{ marginTop: 5, color: "#75818b", fontSize: 9 }}>Large videos upload in resumable chunks and retry automatically if the connection drops.</div>
              </div>}
              {category.key !== "survey_video" && category.key !== "electricity_bill_epvs_waiver" && <div style={{ padding: categoryDocuments.length ? "3px 12px" : "10px 12px", display: "grid", gap: 0 }}>
                {categoryDocuments.map(document => <div key={document.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: "1px solid #edf0f2" }}>
                  <div style={{ width: 32, height: 32, borderRadius: 7, background: "#eaf3f8", color: "#1676b8", display: "flex", alignItems: "center", justifyContent: "center", flex: "0 0 auto" }}><ExternalLink size={15} /></div>
                  <div style={{ flex: 1, minWidth: 0 }}><div title={document.file_name} style={{ fontSize: 11, fontWeight: 600, color: "#263645", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{document.file_name}</div><div style={{ marginTop: 3, fontSize: 9, color: "#89939c" }}>{document.file_size ? (document.file_size >= 1048576 ? `${(document.file_size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(document.file_size / 1024))} KB`) : "Size unknown"} · {document.created_at ? new Date(document.created_at).toLocaleString("en-GB") : ""}</div></div>
                  <button type="button" onClick={() => openDocument(document)} disabled={openingDocument === document.id} style={{ border: "1px solid #d7dee8", borderRadius: 6, padding: "7px 9px", background: "#fff", color: "#334155", fontSize: 10, cursor: "pointer" }}>{openingDocument === document.id ? "Working…" : "Open"}</button>
                  {Number(permissionLevel) >= 4 && <button type="button" onClick={() => deleteDocument(document)} aria-label={`Delete ${document.file_name}`} style={{ border: "1px solid #f0d4d4", borderRadius: 6, padding: 7, background: "#fff", color: "#a33b3b", cursor: "pointer" }}><Trash2 size={14} /></button>}
                </div>)}
                {!categoryDocuments.length && <div style={{ fontSize: 10, color: "#89939c" }}>{documentsLoading ? "Loading files…" : "No files uploaded yet."}</div>}
              </div>}
            </div>

            </>
          })}
                      <div style={{padding:"0 0 14px",display:"grid",gap:8}}>
                        <div style={{border:"1px solid #e1e6eb",borderRadius:9,overflow:"hidden"}}>
                          <button type="button" onClick={() => setExpandedSurveySection(expandedSurveySection === "__all_checklist__" ? "" : "__all_checklist__")} aria-expanded={expandedSurveySection === "__all_checklist__"} style={{display:"flex",alignItems:"center",gap:12,width:"100%",padding:14,border:0,background:"#fff",textAlign:"left",cursor:"pointer"}}>
                            <span style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:30,height:30,borderRadius:8,background:"#e8eef4",color:"#17364b",fontSize:12,fontWeight:700}}>3</span>
                            <span style={{flex:1,minWidth:0}}><span style={{display:"block",fontSize:12,fontWeight:700,color:"#263645"}}>Survey Checklist</span><span style={{display:"block",marginTop:3,fontSize:10,color:"#75818b"}}>{surveyQuestions.filter(([,key]) => String(surveyAnswers[key] || "").trim()).length} of {surveyQuestions.length} answered</span></span>
                            <span style={{fontSize:17,color:"#64748b"}}>{expandedSurveySection === "__all_checklist__" ? "−" : "+"}</span>
                          </button>
                          {expandedSurveySection === "__all_checklist__" && <div style={{padding:14,borderTop:"1px solid #e1e6eb",display:"grid",gap:18}}>
                            {surveyQuestionGroups.map(group => {
                              const groupQuestions = surveyQuestions.filter(([,key]) => group.keys.includes(key))
                              const groupAnswered = groupQuestions.filter(([,key]) => String(surveyAnswers[key] || "").trim()).length
                              return <div key={group.title}>
                                <div style={{fontSize:12,fontWeight:750,color:"#fff",background:"#002d49",padding:"10px 12px",margin:"0 -14px 10px",borderBottom:"1px solid #002d49",display:"flex",justifyContent:"space-between",gap:10,borderRadius:5}}><span>{group.title}</span><span style={{fontSize:10,fontWeight:500,color:"#75818b"}}>{groupAnswered} of {groupQuestions.length}</span></div>
                                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,280px),1fr))",gap:10}}>
                                  {groupQuestions.map(([question,key]) => {
                                    const yesNoKeys = ["listed_conservation","south_wall","canopy_fireproof","wifi_reach","high_energy_appliances","loft_access","copex_consent","existing_solar","scaffolding"]
                                    const isYesNo = yesNoKeys.includes(key)
                                    const isFloor = key === "floor_type"
                                    return <label key={key} style={{display:"grid",alignContent:"start",gap:6,fontSize:11,color:"#475569"}}><span>{question}</span>{isYesNo || isFloor ? <select className="survey-answer-select" value={surveyAnswers[key] || ""} onChange={e=>setSurveyAnswers(current=>({...current,[key]:e.target.value}))} style={{boxSizing:"border-box",width:"100%",minHeight:38,padding:"8px 10px",border:"1px solid #d9dadd",borderRadius:7,font:"inherit",backgroundColor:String(surveyAnswers[key] ?? "").trim().length === 0 ? "#fff1dc" : "#fff",color:String(surveyAnswers[key] ?? "").trim().length === 0 ? "#89939c" : "#263645"}}><option value="">Select answer</option>{(isFloor ? ["Suspended","Concrete"] : ["Yes","No","Not sure"]).map(option=><option key={option} value={option}>{option}</option>)}</select> : <input value={surveyAnswers[key] || ""} onChange={e=>setSurveyAnswers(current=>({...current,[key]:e.target.value}))} placeholder="Enter answer" style={{boxSizing:"border-box",width:"100%",minHeight:38,padding:"8px 10px",border:"1px solid #d9dadd",borderRadius:7,font:"inherit",background:String(surveyAnswers[key] || "").trim() ? "#fff" : "#fff1dc"}}/>}</label>
                                  })}
                                </div>
                              </div>
                            })}
                          </div>}
                        </div>
                        <div style={{border:"1px solid #e1e6eb",borderRadius:9,overflow:"hidden",background:"#fff"}}>
                          <button type="button" onClick={()=>setSurveyPhotosExpanded(value=>!value)} aria-expanded={surveyPhotosExpanded} style={{display:"flex",alignItems:"center",gap:12,width:"100%",minHeight:60,boxSizing:"border-box",padding:"12px 14px",border:0,background:"#fff",textAlign:"left",cursor:"pointer"}}>
                            <span style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:30,height:30,borderRadius:8,background:"#e8eef4",color:"#17364b",fontSize:12,fontWeight:700,flex:"0 0 auto"}}>4</span>
                            <span style={{flex:1,minWidth:0}}><span style={{display:"block",fontSize:12,fontWeight:700,color:"#263645"}}>Photos</span><span style={{display:"block",marginTop:4,fontSize:10,color:"#75818b"}}>Add photos to each section. Photos are saved and included in the PDF when you generate the full survey PDF.</span></span>
                            <span style={{fontSize:10,color:"#64748b",whiteSpace:"nowrap"}}>{documents.filter(d=>d.category==="survey_photos").length} saved</span>
                            <span style={{fontSize:17,color:"#64748b"}}>{surveyPhotosExpanded?"−":"+"}</span>
                          </button>
                          {surveyPhotosExpanded && <>
                          <div style={{padding:14,background:"#f8fafc",borderTop:"1px solid #e1e6eb",borderBottom:"1px solid #e1e6eb"}}>

                            <div style={{fontSize:10,color:"#75818b"}}>Add photos to each section. They will be saved and included in the PDF when you generate it.</div>
                            <div style={{fontSize:10,color:"#75818b",marginTop:5}}>{documents.filter(d=>d.category==="survey_photos").length} saved photos · uploads save automatically</div>
                          </div>
                          <div style={{padding:12,display:"block"}}>
                            {surveyPhotoSectionGroups.map(group => <div key={group.title} style={{marginBottom:18}}>
                              <div style={{fontSize:12,fontWeight:750,color:"#fff",background:"#002d49",padding:"10px 12px",marginBottom:10,borderBottom:"1px solid #002d49",display:"flex",justifyContent:"space-between",gap:10,borderRadius:5}}><span>{group.title}</span><span style={{fontSize:10,fontWeight:500,color:"#dbe7f0"}}>{group.sections.filter(section=>documents.some(d=>d.category==="survey_photos"&&d.survey_section===section)||pendingSurveyPhotos.some(item=>item.section===section)).length} of {group.sections.length}</span></div>
                              <div style={{display:"grid",gridTemplateColumns:group.title==="Electrical & battery"?"repeat(4,minmax(0,1fr))":"repeat(auto-fit,minmax(min(100%,280px),1fr))",gap:10,marginBottom:18}}>
                                {group.sections.map(section=>{
                                  const index=surveyPhotoSections.indexOf(section)
                                  const savedPhotos=documents.filter(d=>d.category==="survey_photos"&&d.survey_section===section)
                                  const pendingPhotos=pendingSurveyPhotos.map((item,pendingIndex)=>({...item,pendingIndex})).filter(item=>item.section===section)
                                  const hasPhotos=savedPhotos.length>0||pendingPhotos.length>0
                                  return <div key={section} style={{border:"1px solid #e1e6eb",borderRadius:9,overflow:"hidden",background:"#fff"}}>
                                    <div style={{display:"flex",alignItems:"center",gap:9,padding:"11px 12px",background:"#e8f1f8",borderBottom:"1px solid #d5e3ef"}}>
                                      <span style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:25,height:25,borderRadius:7,background:"#d2e3f0",color:"#17364b",fontSize:10,fontWeight:700}}>{index+1}</span>
                                      <span style={{flex:1,fontSize:11,fontWeight:700,color:"#17364b"}}>{section}</span>
                                      <span style={{fontSize:9,color:"#526d82"}}>{hasPhotos?"Photos added":"No photos"}</span>
                                    </div>
                                    <div style={{padding:11,display:"grid",gap:8,background:hasPhotos?"#fff":"#fff1dc"}}>
                                      {hasPhotos ? <div style={{display:"flex",alignItems:"center",gap:7,padding:"9px 10px",border:"1px solid #d5e3ef",borderRadius:7,background:"#f5f9fc",color:"#17364b",fontSize:10,fontWeight:700,minWidth:0}}><FileUp size={14}/><span style={{flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={savedPhotos[0]?.file_name || pendingPhotos[0]?.file?.name}>{savedPhotos[0]?.file_name || pendingPhotos[0]?.file?.name}</span>{savedPhotos[0] && <><button type="button" onClick={()=>openDocument(savedPhotos[0])} disabled={openingDocument===savedPhotos[0].id} style={{border:"1px solid #d7dee8",borderRadius:5,padding:"4px 6px",background:"#fff",color:"#334155",fontSize:9,cursor:"pointer",flex:"0 0 auto"}}>Open</button><button type="button" onClick={()=>deleteDocument(savedPhotos[0])} aria-label={`Delete ${savedPhotos[0].file_name}`} style={{border:"1px solid #f0d4d4",borderRadius:5,padding:"4px 6px",background:"#fff",color:"#a33b3b",fontSize:9,cursor:"pointer",flex:"0 0 auto"}}>×</button></>}</div> : <label style={{display:"inline-flex",alignItems:"center",justifyContent:"center",gap:7,padding:"9px 10px",border:"1px dashed #b9c7d4",borderRadius:7,background:"#fff",color:"#263645",fontSize:10,fontWeight:700,cursor:generatingSurvey?"wait":"pointer",opacity:generatingSurvey?.6:1}}>
                                        <FileUp size={14}/>Add photo to this section
                                        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={generatingSurvey || uploadingCategory === "survey_photos"} onChange={event=>{const files=Array.from(event.target.files||[]);void uploadSurveyPhotos(files,section);event.target.value=""}} style={{display:"none"}}/>
                                      </label>}
                                      {pendingPhotos.map(item=><div key={item.pendingIndex} style={{display:"flex",alignItems:"center",gap:7,fontSize:10,color:"#475569"}}><FileUp size={13}/><span style={{flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={item.file.name}>{item.file.name}</span><button type="button" onClick={()=>setPendingSurveyPhotos(current=>current.filter((_,i)=>i!==item.pendingIndex))} disabled={generatingSurvey} style={{border:"1px solid #f0d4d4",borderRadius:5,padding:"4px 6px",background:"#fff",color:"#a33b3b",fontSize:9,cursor:"pointer"}}>Remove</button></div>)}
                                      {pendingPhotos.map(item=><div key={item.pendingIndex} style={{display:"flex",alignItems:"center",gap:7,fontSize:10,color:"#475569"}}><FileUp size={13}/><span style={{flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={item.file.name}>{item.file.name}</span><button type="button" onClick={()=>setPendingSurveyPhotos(current=>current.filter((_,i)=>i!==item.pendingIndex))} disabled={generatingSurvey} style={{border:"1px solid #f0d4d4",borderRadius:5,padding:"4px 6px",background:"#fff",color:"#a33b3b",fontSize:9,cursor:"pointer"}}>Remove</button></div>)}
                                      {!hasPhotos&&<div style={{fontSize:10,color:"#89939c"}}>No photos added for this section yet.</div>}
                                    </div>
                                  </div>
                                })}
                              </div>
                            </div>)}
                          </div>
                          </>}
                        </div>
                        <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"center",marginTop:16}}>
                          <span style={{fontSize:10,color:"#64748b"}}>{surveySaving ? "Saving checklist…" : "Checklist answers save automatically"}</span>
                          <button type="button" onClick={generateSurveyPdf} disabled={generatingSurvey} style={{border:0,borderRadius:7,padding:"10px 14px",background:"#002d49",color:"#fff",fontWeight:700,cursor:"pointer"}}>{generatingSurvey?"Generating PDF…":"Generate full survey PDF"}</button>
                        </div>
                      </div>
                    </div>
            </>

        </div>
      </div>

      </>}

      {activeTab === "details" && <>
      <div className="card">
        <div className="card-head">
          <div>
            <h2>Deal information</h2>
            <p>Customer and deal information</p>
          </div>
        </div>

        <div style={{ padding: "0 20px 20px" }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: "14px",
              marginBottom: "18px",
            }}
          >
            <div>
              <label
                style={{
                  display: "block",
                  fontSize: "10px",
                  fontWeight: 600,
                  color: "#777",
                  marginBottom: "6px",
                }}
              >
                Installation start date
              </label>
              <div
                style={{
                  padding: "10px 12px",
                  background: "#f7f7f8",
                  border: "1px solid #e5e5e7",
                  borderRadius: "7px",
                  fontSize: "12px",
                }}
              >
                {formatDate(deal.installation_start_date)}
              </div>
            </div>

            <div>
              <label
                style={{
                  display: "block",
                  fontSize: "10px",
                  fontWeight: 600,
                  color: "#777",
                  marginBottom: "6px",
                }}
              >
                Admin fee received date
              </label>
              <div
                style={{
                  padding: "10px 12px",
                  background: "#f7f7f8",
                  border: "1px solid #e5e5e7",
                  borderRadius: "7px",
                  fontSize: "12px",
                }}
              >
                {formatDate(deal.admin_fee_received_date)}
              </div>
            </div>
          </div>

          <div style={{ marginBottom: "18px" }}>
            <label
              style={{
                display: "block",
                fontSize: "10px",
                fontWeight: 600,
                color: "#777",
                marginBottom: "6px",
              }}
            >
              Customer
            </label>
            <div
              style={{
                padding: "10px 12px",
                background: "#f7f7f8",
                border: "1px solid #e5e5e7",
                borderRadius: "7px",
                fontSize: "12px",
              }}
            >
              {deal.customer_name || "—"}
            </div>
          </div>

          <div style={{ marginBottom: "18px" }}>
            <label
              style={{
                display: "block",
                fontSize: "10px",
                fontWeight: 600,
                color: "#777",
                marginBottom: "6px",
              }}
            >
              Contract number
            </label>
            <div
              style={{
                padding: "10px 12px",
                background: "#f7f7f8",
                border: "1px solid #e5e5e7",
                borderRadius: "7px",
                fontSize: "12px",
              }}
            >
              {deal.contract_number || "—"}
            </div>
          </div>

          <div style={{ marginBottom: "18px" }}>
            <label
              style={{
                display: "block",
                fontSize: "10px",
                fontWeight: 600,
                color: "#777",
                marginBottom: "6px",
              }}
            >
              Pipedrive stage
            </label>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: "8px 11px",
                background: "#eef6fb",
                border: "1px solid #cfe2ef",
                borderRadius: "7px",
                fontSize: "12px",
                fontWeight: 700,
                color: "#1676b8",
              }}
            >
              {pipedriveStage}
            </div>
          </div>

          <div style={{ marginBottom: "18px" }}>
            <label
              htmlFor="address"
              style={{
                display: "block",
                fontSize: "10px",
                fontWeight: 600,
                color: "#777",
                marginBottom: "6px",
              }}
            >
              Address
            </label>
            <input
              id="address"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Enter address"
              style={{
                width: "100%",
                boxSizing: "border-box",
                height: "40px",
                padding: "0 12px",
                border: "1px solid #d9dadd",
                borderRadius: "7px",
                outline: "none",
                fontFamily: "inherit",
                fontSize: "12px",
              }}
            />
          </div>

          <div style={{ marginBottom: "18px" }}>
            <label
              htmlFor="postcode"
              style={{
                display: "block",
                fontSize: "10px",
                fontWeight: 600,
                color: "#777",
                marginBottom: "6px",
              }}
            >
              Postcode
            </label>
            <input
              id="postcode"
              type="text"
              value={postcode}
              onChange={(e) => setPostcode(e.target.value)}
              placeholder="Enter postcode"
              style={{
                width: "100%",
                boxSizing: "border-box",
                height: "40px",
                padding: "0 12px",
                border: "1px solid #d9dadd",
                borderRadius: "7px",
                outline: "none",
                fontFamily: "inherit",
                fontSize: "12px",
              }}
            />
          </div>

          <div>
            <label
              htmlFor="salesperson"
              style={{
                display: "block",
                fontSize: "10px",
                fontWeight: 600,
                color: "#777",
                marginBottom: "6px",
              }}
            >
              Salesperson
            </label>
            <input
              id="salesperson"
              type="text"
              value={salesperson}
              onChange={(e) => setSalesperson(e.target.value)}
              placeholder="Enter salesperson"
              style={{
                width: "100%",
                boxSizing: "border-box",
                height: "40px",
                padding: "0 12px",
                border: "1px solid #d9dadd",
                borderRadius: "7px",
                outline: "none",
                fontFamily: "inherit",
                fontSize: "12px",
              }}
            />
          </div>

          {message && (
            <div
              style={{
                marginTop: "14px",
                padding: "10px 12px",
                borderRadius: "7px",
                background: message.includes("successfully")
                  ? "#e8f4ed"
                  : "#fff0f0",
                color: message.includes("successfully")
                  ? "#28734c"
                  : "#a33b3b",
                fontSize: "11px",
              }}
            >
              {message}
            </div>
          )}
        </div>
      </div>
      </>}
    </section>
  )
}

export default CustomerDetail
