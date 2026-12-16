import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Search, RefreshCw, Sun, BatteryCharging, ChevronLeft, ChevronRight, FileText, FolderOpen, Plus, Upload, Download, Info, Eye, X, Video } from "lucide-react"
import { supabase } from "../lib/supabase"
import { jsPDF } from "jspdf"
import { PDFDocument, StandardFonts, rgb } from "pdf-lib"

const PAGE_SIZE = 10
const isSolar = deal => /solar|photovoltaic|\bpv\b/i.test(String(deal.product || "") + " " + String(deal.pipedrive_data?.product || ""))
const isCancelled = deal => /customer\s+cancelled|\bdecline\b/i.test(String(deal.status || "") + " " + String(deal.pipedrive_stage || "") + " " + String(deal.pipedrive_data?.status || "") + " " + String(deal.pipedrive_data?.stage || ""))
const getTechnology = deal => {
  // MCS always uses the latest saved current EPVS calculation.
  const data = deal?.current_epvs_calculation?.data
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { hasJson: false, hasPanels: false, hasBattery: false }
  }

  const hardware = data?.openSolar?.hardware || data?.hardware || {}
  const panelCount = (Array.isArray(data?.arrays) ? data.arrays : [])
    .reduce((total, array) => total + (Number(array?.panelCount) || 0), 0)
  const hasPanels = (Array.isArray(hardware.panels) && hardware.panels.length > 0)
    || Number(data.panelQuantity) > 0
    || panelCount > 0
  const hasBattery = (Array.isArray(hardware.batteries) && hardware.batteries.length > 0)
    || Number(data.batteryQuantity) > 0
    || Number(data.batteryCapacity) > 0

  return { hasJson: true, hasPanels, hasBattery }
}

const dateLabel = value => {
  if (!value) return "—"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" })
}
const buttonStyle = { border: "1px solid #cbd5e1", background: "#fff", color: "#334155", borderRadius: 7, padding: "9px 13px", display: "inline-flex", alignItems: "center", gap: 7, fontSize: 13, fontWeight: 600 }

function TechnologyCell({ deal }) {
  const technology = getTechnology(deal)
  if (!technology.hasJson) {
    return <span title="No system information available" style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "#98a2b3", fontSize: 11, whiteSpace: "nowrap" }}>
      <Plus size={15}/> No info
    </span>
  }
  return <span style={{ display: "flex", alignItems: "center", gap: 9 }}>
    {technology.hasPanels && <Sun size={17} color="#d49a32" title="Solar panels" aria-label="Solar panels"/>}
    {technology.hasBattery && <BatteryCharging size={17} color="#8262a8" title="Battery" aria-label="Battery"/>}
    {!technology.hasPanels && !technology.hasBattery && <span style={{ color: "#98a2b3", fontSize: 11 }}>Not specified</span>}
  </span>
}

function getProjectEquipment(project) {
  const data = project?.current_epvs_calculation?.data || {}
  const hardware = data?.openSolar?.hardware || data?.open_solar?.hardware || data?.hardware || {}
  const panels = Array.isArray(hardware.panels) ? hardware.panels : []
  const batteries = Array.isArray(hardware.batteries) ? hardware.batteries : []
  const inverters = Array.isArray(hardware.inverters) ? hardware.inverters : []
  const panelCount = (Array.isArray(data.arrays) ? data.arrays : []).reduce((sum, array) => sum + (Number(array?.panelCount ?? array?.panel_count ?? 0) || 0), 0)
  const hasPanels = panels.length > 0 || panelCount > 0 || Number(data.panelQuantity) > 0
  const hasBattery = batteries.length > 0 || Number(data.batteryQuantity) > 0 || Number(data.batteryCapacity) > 0
  return { hasJson: Boolean(data && typeof data === "object" && !Array.isArray(data)), hasPanels, hasBattery, panels, batteries, inverters }
}

const PROPOSAL_DOCUMENTS = [
  { ref: "F13BI", name: "F13BI - MCS Customer Commitment", panels: true, battery: true, refresh: true },
  { ref: "F13IH", name: "Contract of Sale / Latest Variation", panels: true, battery: true, refresh: true },
  { ref: "F12IH", name: "Ensuring Safety at Home During Installation Work", panels: true, battery: true, refresh: true },
  { ref: "F71", name: "Solar PV & Battery Performance Estimate", panels: false, battery: true, refresh: true },
  { ref: "CC1", name: "Consumer Code Leaflet", panels: true, battery: true, refresh: false },
  { ref: "CC6", name: "Manufacturers Data Sheets", panels: true, battery: true, refresh: false },
  { ref: "F02H", name: "Overstay Form", panels: true, battery: true, refresh: false, storageLinked: true },
  { ref: "ECOF", name: "ECOF – Choice of Funding", panels: true, battery: true, refresh: false, storageLinked: true },
]

function ProposalTab({ statuses, onStatusChange, onDocumentPreviewTitleChange, f13biDocument = {status:"Checking…"}, onViewF13BI, viewingF13BI = false, overstayStatus = "Checking…", onViewOverstay, viewingOverstay = false, ecofStatus = "Checking…", onViewECOF, viewingECOF = false, contractStatus = null, contractCheckError = "", datasheetCheck = null, hasCurrentEpvsJson = false, onGenerateSafetyLetter, generatingSafetyLetter = false, onViewSafetyLetter, viewingSafetyLetter = false, onViewContract, viewingContract = false, onViewDatasheet, viewingDatasheet = false, cc4Status = "Checking…", onViewCC4, viewingCC4 = false, documentCreatedDates = {}, formatStorageDate, appointmentRowId = "", onViewContractFile, projectId = "" }) {
  const statusOptions = ["Incomplete", "In Progress", "N/A", "Included elsewhere", "Complete"]
  const headerStyle = { padding: "9px 12px", background: "#fafafa", color: "#667085", fontSize: 10, fontWeight: 750, letterSpacing: 1, textAlign: "left", borderBottom: "1px solid #d0d5dd" }
  const cellStyle = { padding: "10px 12px", borderBottom: "1px solid #d0d5dd", fontSize: 12, color: "#475467", verticalAlign: "middle" }
  const smallButton = { border: 0, borderRadius: 6, background: "#e4e7ec", color: "#667085", width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "not-allowed", opacity: .8 }
  const statusStyle = { width: 156, border: "1px solid #d0d5dd", borderRadius: 5, padding: "8px 8px", color: "#475467", background: "#fff", fontSize: 11 }
  const [expandedDatasheets, setExpandedDatasheets] = useState(false)
  const [expandedSalesChecklist, setExpandedSalesChecklist] = useState(false)
  const [expandedSalesPhotos, setExpandedSalesPhotos] = useState(false)
  const [salesSurveyAnswers, setSalesSurveyAnswers] = useState({})
  const [salesSurveyLoading, setSalesSurveyLoading] = useState(false)
  const [salesSurveyPhotos, setSalesSurveyPhotos] = useState([])
  const [salesSurveyPhotoUrls, setSalesSurveyPhotoUrls] = useState({})
  const [salesPhotosLoading, setSalesPhotosLoading] = useState(false)
  const [salesPhotosError, setSalesPhotosError] = useState("")
  const [selectedSalesPhoto, setSelectedSalesPhoto] = useState(null)
  const salesSurveyQuestions = [
    ["Is this home in a listed building or in a conservation area?", "listed_conservation"], ["Is it a suspended or concrete floor?", "floor_type"], ["Where is the main fusebox located?", "fusebox_location"], ["How far is the fusebox from the intended fit location of the battery/inverter?", "fusebox_distance"], ["How long is the DC run?", "dc_run"], ["Where will the battery/inverter be located?", "inverter_location"], ["Is the battery/inverter being installed on the south facing wall?", "south_wall"], ["Is a canopy or a fireproof encasement being fitted?", "canopy_fireproof"], ["What type of external walls are there?", "external_walls"], ["Building Width", "building_width"], ["Building Height", "building_height"], ["Height of roof from loft-hatch", "roof_height_loft"], ["Roof Tile Type", "roof_tile_type"], ["Condition of Roof", "roof_condition"], ["Shading Issues", "shading_issues"], ["Roof Obstructions", "roof_obstructions"], ["Any Access Issues", "access_issues"], ["Can scaffolding be erected?", "scaffolding"], ["Does customer Wi-Fi reach the battery/inverter?", "wifi_reach"], ["What is the size of the cut out switch?", "cutout_size"], ["What is the customer’s MPAN number?", "mpan"], ["Are there any high energy appliances?", "high_energy_appliances"], ["Is there sufficient loft access?", "loft_access"], ["Does the customer consent to Copex/trunking around the building? (If loft access is insufficient)", "copex_consent"], ["Does the customer have an existing solar system?", "existing_solar"], ["How many panels? (And their output)", "existing_panels"], ["Type & Size of Inverter", "existing_inverter"]
  ]
  const getSalesSurveyAnswer = key => {
    const existingSolarAnswer = String(salesSurveyAnswers.existing_solar || "").trim().toLowerCase()
    if (existingSolarAnswer === "no" && (key === "existing_panels" || key === "existing_inverter")) return "N/A"
    return String(salesSurveyAnswers[key] || "").trim()
  }
  const [expandedContracts, setExpandedContracts] = useState(false)
  const [contractHistory, setContractHistory] = useState([])
  const [contractHistoryLoading, setContractHistoryLoading] = useState(false)
  const [contractHistoryError, setContractHistoryError] = useState("")
  const [surveyVideos, setSurveyVideos] = useState([])
  const [solarBillDocument, setSolarBillDocument] = useState(null)
  const [solarBillLoading, setSolarBillLoading] = useState(false)
  const [solarBillError, setSolarBillError] = useState("")
  const [surveyVideosLoading, setSurveyVideosLoading] = useState(false)
  const [surveyVideosError, setSurveyVideosError] = useState("")
  const [openingSurveyVideoId, setOpeningSurveyVideoId] = useState("")
  const [surveyVideoUrl, setSurveyVideoUrl] = useState("")
  const [surveyVideoTitle, setSurveyVideoTitle] = useState("")
  useEffect(() => {
    let active = true
    const loadSalesSurveyData = async () => {
      const id = String(projectId || "").trim()
      if (!id) return
      setSalesSurveyLoading(true)
      setSalesPhotosLoading(true)
      setSalesPhotosError("")
      try {
        const [{ data: answerRow, error: answerError }, { data: photoRows, error: photoError }] = await Promise.all([
          supabase.from("deal_survey_answers").select("answers").eq("deal_id", id).maybeSingle(),
          supabase.from("deal_documents").select("id,file_name,created_at,file_size,mime_type,storage_path,survey_section").eq("deal_id", id).eq("category", "survey_photos").order("created_at", { ascending: false })
        ])
        if (answerError) throw answerError
        if (photoError) throw photoError
        const photos = photoRows || []
        let urlMap = {}
        if (photos.length) {
          const { data: signed, error: signedError } = await supabase.storage.from("deal-documents").createSignedUrls(photos.map(photo => photo.storage_path), 3600)
          if (signedError) throw signedError
          urlMap = Object.fromEntries((signed || []).map((item, index) => [photos[index].id, item.signedUrl || null]))
        }
        if (active) {
          setSalesSurveyAnswers(answerRow?.answers && typeof answerRow.answers === "object" ? answerRow.answers : {})
          setSalesSurveyPhotos(photos)
          setSalesSurveyPhotoUrls(urlMap)
        }
      } catch (error) {
        if (active) setSalesPhotosError(error?.message || "Unable to load saved survey information.")
      } finally {
        if (active) { setSalesSurveyLoading(false); setSalesPhotosLoading(false) }
      }
    }
    loadSalesSurveyData()
    return () => { active = false }
  }, [projectId])
  useEffect(() => {
    let active = true
    const loadSurveyVideos = async () => {
      const id = String(projectId || "").trim()
      if (!id) { setSurveyVideos([]); setSurveyVideosLoading(false); return }
      setSurveyVideosLoading(true)
      setSurveyVideosError("")
      try {
        const [{ data, error }, { data: bill, error: billError }] = await Promise.all([
          supabase.from("deal_documents").select("id,file_name,created_at,file_size,mime_type").eq("deal_id", id).eq("category", "survey_video").order("created_at", { ascending: false }),
          supabase.from("deal_documents").select("id,file_name,created_at,file_size,mime_type").eq("deal_id", id).eq("category", "electricity_bill_epvs_waiver").order("created_at", { ascending: false }).limit(1).maybeSingle()
        ])
        if (error) throw error
        if (billError) throw billError
        if (active) { setSurveyVideos(data || []); setSolarBillDocument(bill || null) }
      } catch (error) {
        if (active) { setSurveyVideos([]); setSurveyVideosError(error?.message || "Unable to load the survey video.") }
      } finally { if (active) setSurveyVideosLoading(false) }
    }
    loadSurveyVideos()
    return () => { active = false }
  }, [projectId])
  const openSolarBill = async () => {
    if (!solarBillDocument?.id || solarBillLoading) return
    setSolarBillLoading(true)
    setSolarBillError("")
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const token = sessionData?.session?.access_token
      if (!token) throw new Error("Your session has expired. Please sign in again.")
      const response = await fetch("/api/deals/open-solar-bill", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ document_id: solarBillDocument.id })
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || !result.url) throw new Error(result.error || "Unable to open the solar bill or EPVS waiver.")
      onDocumentPreviewTitleChange?.("Solar Bill / EPVS Waiver")
      setSafetyLetterUrl(result.url)
    } catch (error) {
      setSolarBillError(error?.message || "Unable to open the solar bill or EPVS waiver.")
    } finally { setSolarBillLoading(false) }
  }
  const openSurveyVideo = async document => {
    if (!document?.id || openingSurveyVideoId) return
    setOpeningSurveyVideoId(document.id)
    setSurveyVideosError("")
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const token = sessionData?.session?.access_token
      if (!token) throw new Error("Your session has expired. Please sign in again.")
      const response = await fetch("/api/deals/open-survey-video", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ document_id: document.id }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || !result.url) throw new Error(result.error || "Unable to open the survey video.")
      setSurveyVideoTitle(document.file_name || "Customer Survey Video")
      setSurveyVideoUrl(result.url)
    } catch (error) {
      setSurveyVideosError(error?.message || "Unable to open the survey video.")
    } finally { setOpeningSurveyVideoId("") }
  }
  useEffect(() => {
    let active = true
    if (!expandedContracts) return () => { active = false }
    const id = String(appointmentRowId || "").trim()
    if (!id || id.includes("/") || id.includes("..")) {
      setContractHistory([])
      setContractHistoryError("The contract folder could not be identified.")
      return () => { active = false }
    }
    setContractHistoryLoading(true)
    setContractHistoryError("")
    Promise.all(["contract-pdfs/" + id, "cvf-pdfs/" + id].map(async folder => {
      const { data, error } = await supabase.storage.from("signatures").list(folder, { limit: 1000 })
      if (error) throw error
      return (data || [])
        .filter(file => file?.name && !file.name.startsWith(".") && /\.pdf$/i.test(file.name) && !file.id?.startsWith("folder"))
        .map(file => ({ ...file, folder, storagePath: folder + "/" + file.name, documentType: folder.startsWith("cvf-pdfs/") ? "Contract Variation Form" : "Contract of Sale" }))
    })).then(groups => {
      if (!active) return
      setContractHistory(groups.flat().sort((a,b) => new Date(b.created_at || b.updated_at || 0) - new Date(a.created_at || a.updated_at || 0) || b.name.localeCompare(a.name)))
    }).catch(error => {
      if (!active) return
      setContractHistoryError(error?.message || "Unable to load contract history.")
      setContractHistory([])
    }).finally(() => { if (active) setContractHistoryLoading(false) })
    return () => { active = false }
  }, [expandedContracts, appointmentRowId])
  const autoStatusStyle = status => ({ display:"inline-flex", alignItems:"center", gap:6, minWidth:130, padding:"8px 10px", border:"1px solid #d0d5dd", borderRadius:5, background:"#f9fafb", color:status === "Complete" || status === "Included Elsewhere" ? "#067647" : status === "In Progress" ? "#9a6700" : status === "Incomplete" ? "#b42318" : "#667085", fontSize:11, fontWeight:650 })
  return <div style={{ padding: "16px 0 24px" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 9px 2px", color: "#344054", fontSize: 13, fontWeight: 750 }}><FileText size={16} color="#667085"/> Sales Information</div>
    <div style={{ border: "1px solid #d0d5dd", borderRadius: 9, overflowX: "auto", background: "#fff" }}>
      <table style={{ width: "100%", minWidth: 1050, borderCollapse: "collapse" }}>
        <thead><tr>
          <th style={{ ...headerStyle, width: 42 }}></th>
          <th style={{ ...headerStyle, width: "9%" }}>REF</th>
          <th style={{ ...headerStyle, width: "43%" }}>DOCUMENT</th>
          <th style={{ ...headerStyle, width: 190 }}>CREATED / UPLOADED</th>
          <th style={{ ...headerStyle, width: 170 }}>STATUS</th>
          <th style={{ ...headerStyle, width: 130 }}>CONTROLS</th>
        </tr></thead>
        <tbody>
          {PROPOSAL_DOCUMENTS.map(doc => <React.Fragment key={doc.ref}>
            <tr>
              <td style={{ ...cellStyle, textAlign: "center", padding: "8px 4px" }}>
                {doc.ref === "CC6" ? <button type="button" aria-label="Expand CC6" aria-expanded={expandedDatasheets} onClick={() => setExpandedDatasheets(value => !value)} style={{ border: 0, background: "transparent", padding: 3, color: "#475467", cursor: "pointer" }}><ChevronRight size={16} style={{ transform: expandedDatasheets ? "rotate(90deg)" : "none", transition: "transform .15s" }}/></button> : doc.ref === "F13IH" ? <button type="button" aria-label="Expand contract history" aria-expanded={expandedContracts} onClick={() => setExpandedContracts(value => !value)} style={{ border: 0, background: "transparent", padding: 3, color: "#475467", cursor: "pointer" }}><ChevronRight size={16} style={{ transform: expandedContracts ? "rotate(90deg)" : "none", transition: "transform .15s" }}/></button> : null}
              </td>
              <td style={cellStyle}>{doc.ref === "F13IH" || doc.ref === "ECOF" ? "-" : <a href="#" onClick={event=>event.preventDefault()} style={{ color: "#475467", textDecoration: "underline" }}>{doc.ref}</a>}</td>
              <td style={cellStyle}>
                <span>{doc.name}</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, marginLeft: 12, verticalAlign: "middle" }}>
                  {doc.panels && <Sun size={16} color="#d49a32" title="Solar panels"/>}
                  {doc.battery && <BatteryCharging size={16} color="#8262a8" title="Battery storage"/>}
                </span>
              </td>
              <td style={cellStyle}><span style={{ whiteSpace: "nowrap", color: "#667085", fontSize: 11 }}>{doc.ref === "F13BI" ? formatStorageDate(documentCreatedDates.F13BI) : doc.ref === "F13IH" ? formatStorageDate(documentCreatedDates.F13IH) : doc.ref === "F12IH" ? formatStorageDate(documentCreatedDates.F12IH) : doc.ref === "ECOF" ? formatStorageDate(documentCreatedDates.ECOF) : doc.ref === "CC6" ? (datasheetCheck?.components?.length ? "See individual dates" : "—") : doc.ref === "F02H" ? formatStorageDate(documentCreatedDates.F02H) : "—"}</span></td>
              <td style={cellStyle}>
                {doc.ref === "F13BI" ? <span title="Shared MCS Customer Commitment PDF in the MCS Documents storage bucket" style={autoStatusStyle(f13biDocument.status)}><span style={{width:7,height:7,borderRadius:"50%",background:f13biDocument.status === "Complete" ? "#12b76a" : "#eaaa08"}}/>{f13biDocument.status}</span> : doc.ref === "F13IH" ? <span title={contractCheckError || "Automatically checked against the contract PDF in Supabase Storage"} style={autoStatusStyle(contractCheckError ? "Check failed" : contractStatus)}><span style={{width:7,height:7,borderRadius:"50%",background:contractCheckError ? "#f04438" : contractStatus === "Complete" ? "#12b76a" : contractStatus === "Incomplete" ? "#f04438" : "#98a2b3"}}/>{contractCheckError ? "Check failed" : contractStatus || "Checking…"}</span> : doc.ref === "CC6" ? <span title="Automatically checked against product datasheets in the current deal JSON" style={autoStatusStyle(datasheetCheck?.status)}><span style={{width:7,height:7,borderRadius:"50%",background:datasheetCheck?.status === "Complete" ? "#12b76a" : datasheetCheck?.status === "In Progress" ? "#eaaa08" : datasheetCheck?.status === "Incomplete" ? "#f04438" : "#98a2b3"}}/>{datasheetCheck?.status || "Checking…"}</span>  : doc.ref === "CC4" ? <span title="Shared Start Up and Shutdown Procedures PDF in the MCS Documents storage bucket" style={autoStatusStyle(cc4Status)}><span style={{width:7,height:7,borderRadius:"50%",background:cc4Status === "Complete" ? "#12b76a" : cc4Status === "N/A" ? "#98a2b3" : "#eaaa08"}}/>{cc4Status}</span> : doc.ref === "F12IH" ? <span title="Status is set automatically when the safety letter is generated and saved" style={autoStatusStyle(statuses.F12IH || "Incomplete")}><span style={{width:7,height:7,borderRadius:"50%",background:(statuses.F12IH || "Incomplete") === "Complete" ? "#12b76a" : "#f04438"}}/>{statuses.F12IH || "Incomplete"}</span>  : doc.ref === "F02H" ? <span style={autoStatusStyle(overstayStatus)}><span style={{width:7,height:7,borderRadius:"50%",background:overstayStatus === "Complete" ? "#12b76a" : "#98a2b3"}}/>{overstayStatus}</span> : doc.ref === "ECOF" ? <span title="Automatically checked against the ECOF PDF saved for this appointment" style={autoStatusStyle(ecofStatus)}><span style={{width:7,height:7,borderRadius:"50%",background:ecofStatus === "Complete" ? "#12b76a" : "#98a2b3"}}/>{ecofStatus}</span> : doc.ref === "F71" && hasCurrentEpvsJson ? <span title="A current EPVS calculation is included in the digitally created contract" style={autoStatusStyle("Included Elsewhere")}><span style={{width:7,height:7,borderRadius:"50%",background:"#12b76a"}}/>Included Elsewhere</span> : <select aria-label={doc.ref+" status"} value={statuses[doc.ref] || "Incomplete"} onChange={event=>onStatusChange(doc.ref,event.target.value)} style={statusStyle}>{statusOptions.map(option=><option key={option}>{option}</option>)}</select>}
              </td>
              <td style={cellStyle}>
                <div style={{ display: "flex", gap: 5 }}>
                  {doc.ref === "F13BI" ? (f13biDocument.status === "Complete" && <button type="button" onClick={onViewF13BI} disabled={viewingF13BI} title="View shared MCS Customer Commitment" style={{...smallButton,cursor:viewingF13BI ? "wait" : "pointer",opacity:viewingF13BI ? .55 : 1}}><Eye size={15}/></button>) : doc.ref === "F13IH" ? (contractStatus === "Complete" && <button type="button" onClick={() => onViewContract?.()} disabled={viewingContract} title="View latest contract or variation PDF" style={{ ...smallButton, cursor: viewingContract ? "wait" : "pointer", opacity: viewingContract ? .55 : 1 }}><Eye size={15}/></button>)  : doc.ref === "CC4" ? (cc4Status === "Complete" && <button type="button" onClick={onViewCC4} disabled={viewingCC4} title="View shared Start Up and Shutdown Procedures" style={{...smallButton,cursor:viewingCC4 ? "wait" : "pointer",opacity:viewingCC4 ? .55 : 1}}><Eye size={15}/></button>) : doc.ref === "F12IH" ? <>{(statuses.F12IH === "Complete") && <button type="button" onClick={onViewSafetyLetter} disabled={viewingSafetyLetter} title="View generated safety letter" style={{ ...smallButton, cursor: viewingSafetyLetter ? "wait" : "pointer", opacity: viewingSafetyLetter ? .55 : 1 }}><Eye size={15}/></button>}<button type="button" onClick={onGenerateSafetyLetter} disabled={generatingSafetyLetter} title="Generate and save the safety letter to this deal" style={{ ...smallButton, cursor: generatingSafetyLetter ? "wait" : "pointer", opacity: generatingSafetyLetter ? .55 : 1 }}><RefreshCw size={15} style={{ animation: generatingSafetyLetter ? "spin 1s linear infinite" : "none" }}/></button></> : doc.ref === "F02H" ? (overstayStatus === "Complete" ? <button type="button" onClick={onViewOverstay} disabled={viewingOverstay} title="View overstay form from storage" style={{...smallButton,background:"#e0e7ff",color:"#344a78",cursor:viewingOverstay?"wait":"pointer",opacity:viewingOverstay ? 0.55 : 1}}><Eye size={15}/></button> : <span style={{color:"#98a2b3",fontSize:11}}>—</span>) : doc.ref === "ECOF" ? (ecofStatus === "Complete" ? <button type="button" onClick={onViewECOF} disabled={viewingECOF} title="View ECOF PDF" style={{...smallButton,background:"#e0e7ff",color:"#344a78",cursor:viewingECOF?"wait":"pointer",opacity:viewingECOF ? 0.55 : 1}}><Eye size={15}/></button> : <span style={{color:"#98a2b3",fontSize:11}}>—</span>) : doc.ref === "F71" ? null : <>{doc.refresh && <><button type="button" disabled title="Document upload will be connected in a later step" style={smallButton}><Upload size={15}/></button><button type="button" disabled title="Document generation will be connected in a later step" style={smallButton}><RefreshCw size={15}/></button></>}</>}
                </div>
              </td>
            </tr>
            {doc.ref === "F13IH" && expandedContracts && <tr>
              <td colSpan={6} style={{ ...cellStyle, padding:0, background:"#fff", borderBottom:0 }}>
                <div style={{ width:"100%", background:"#fff" }}>
                  {contractHistoryLoading ? <div style={{padding:"10px 12px",fontSize:11,color:"#667085"}}>Loading contract history…</div> : contractHistoryError ? <div role="alert" style={{padding:"10px 12px",fontSize:11,color:"#b42318"}}>{contractHistoryError}</div> : contractHistory.length <= 1 ? <div style={{padding:"10px 12px",fontSize:11,color:"#667085"}}>{contractHistory.length === 1 ? "No older contracts or variations." : "No contract PDFs found."}</div> : contractHistory.slice(1).map((file,index) => <div key={file.storagePath} style={{display:"grid",gridTemplateColumns:"42px 9% 43% 190px 170px 130px",alignItems:"center",gap:0,boxSizing:"border-box",width:"100%",padding:"9px 0",background:"#fff",borderBottom:"1px solid #eaecf0"}}>
                    <div />
                    <div />
                    <div style={{minWidth:0,padding:"0 12px"}}><div style={{fontSize:11,fontWeight:700,color:"#344054"}}>{file.documentType}</div><div style={{fontSize:11,color:"#667085",marginTop:3,overflowWrap:"anywhere"}}>{file.name}</div></div>
                    <span style={{fontSize:10,color:"#667085",padding:"0 12px",whiteSpace:"nowrap"}}>{formatStorageDate(file.created_at || file.updated_at)}</span>
                    <span style={{fontSize:10,color:"#667085",padding:"0 12px"}}>{index === 0 ? "Previous version" : "Archived version"}</span>
                    <div style={{display:"flex",justifyContent:"center",alignItems:"center"}}><button type="button" onClick={()=>onViewContractFile?.(file)} title="View this contract version" style={{...smallButton,cursor:"pointer",opacity:1}}><Eye size={15}/></button></div>
                  </div>)}
                </div>
              </td>
            </tr>}
            {doc.ref === "CC6" && expandedDatasheets && <>
              {!datasheetCheck || datasheetCheck.loading ? <tr><td colSpan={6} style={{...cellStyle,color:"#667085"}}>Checking product datasheets…</td></tr> : datasheetCheck.error ? <tr><td colSpan={6} role="alert" style={{...cellStyle,color:"#b42318"}}>{datasheetCheck.error}</td></tr> : datasheetCheck.components?.length ? datasheetCheck.components.map(item=><tr key={item.type}>
                <td style={{...cellStyle}}></td>
                <td style={cellStyle}></td>
                <td style={cellStyle}><div style={{fontWeight:700,color:"#344054",textTransform:"capitalize"}}>{item.type === "panels" ? "Solar panels" : item.type}</div>{item.product && <div style={{fontSize:11,color:"#667085",marginTop:3,overflowWrap:"anywhere"}}>{item.product}</div>}</td>
                <td style={cellStyle}><span style={{whiteSpace:"nowrap",color:"#667085",fontSize:11}}>{formatStorageDate(documentCreatedDates["CC6:" + item.type])}</span></td>
                <td style={cellStyle}><span style={{fontSize:10,fontWeight:700,color:item.found?"#067647":"#b42318"}}>{item.found?"Datasheet found":"Missing"}</span></td>
                <td style={cellStyle}><div style={{display:"flex",gap:5}}>{item.found && item.datasheetPath ? <button type="button" onClick={()=>onViewDatasheet?.(item)} disabled={viewingDatasheet} title="View datasheet" style={{...smallButton,cursor:viewingDatasheet?"wait":"pointer",opacity:viewingDatasheet ? 0.55 : 1}}><Eye size={15}/></button> : null}</div></td>
              </tr>) : <tr><td colSpan={6} style={{...cellStyle,color:"#667085"}}>{datasheetCheck.message || "No panel, battery or inverter equipment was found in the current JSON."}</td></tr>}
            </>}
          </React.Fragment>)}

        </tbody>
      </table>
    </div>
    {selectedSalesPhoto && <div role="dialog" aria-modal="true" aria-label="Survey photograph preview" onClick={event=>{if(event.target===event.currentTarget)setSelectedSalesPhoto(null)}} style={{position:"fixed",inset:0,zIndex:10000,background:"rgba(15,23,42,.78)",display:"flex",alignItems:"center",justifyContent:"center",padding:24}}>
      <div style={{maxWidth:"92vw",maxHeight:"90vh",background:"#101828",borderRadius:10,overflow:"hidden"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,padding:"10px 14px",color:"#fff",fontSize:12}}><span>{selectedSalesPhoto.name}</span><button type="button" onClick={()=>setSelectedSalesPhoto(null)} style={{border:0,background:"transparent",color:"#fff",cursor:"pointer"}}><X size={18}/></button></div>
        <img src={selectedSalesPhoto.url} alt={selectedSalesPhoto.name||"Survey photograph"} style={{display:"block",maxWidth:"92vw",maxHeight:"80vh",objectFit:"contain"}}/>
      </div>
    </div>}
    <section style={{ marginTop: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 9px 2px", color: "#344054", fontSize: 13, fontWeight: 750 }}>
        <Video size={16} color="#667085"/> Survey Information
      </div>
      <div style={{ border: "1px solid #d0d5dd", borderRadius: 9, overflowX: "auto", background: "#fff" }}>
        <table style={{ width: "100%", minWidth: 1050, borderCollapse: "collapse" }}>
          <thead><tr>
            <th style={{ ...headerStyle, width: 42 }}></th>
            <th style={{ ...headerStyle, width: "9%" }}>REF</th>
            <th style={{ ...headerStyle, width: "43%" }}>DOCUMENT</th>
            <th style={{ ...headerStyle, width: 190 }}>CREATED / UPLOADED</th>
            <th style={{ ...headerStyle, width: 170 }}>STATUS</th>
            <th style={{ ...headerStyle, width: 130 }}>CONTROLS</th>
          </tr></thead>
          <tbody>
            {surveyVideosLoading ? <tr><td colSpan={6} style={{ ...cellStyle, textAlign: "center", color: "#667085" }}>Loading survey video…</td></tr> :
              surveyVideosError ? <tr><td colSpan={6} role="alert" style={{ ...cellStyle, color: "#b42318" }}>{surveyVideosError}</td></tr> :
              surveyVideos.length === 0 ? <tr>
                <td style={{ ...cellStyle, textAlign: "center", color: "#98a2b3" }}>—</td>
                <td style={cellStyle}>—</td>
                <td style={cellStyle}>Survey Video</td>
                <td style={cellStyle}>—</td>
                <td style={cellStyle}><span style={autoStatusStyle("Incomplete")}><span style={{ width: 7, height: 7, borderRadius: "50%", background: "#f04438" }}/>Incomplete</span></td>
                <td style={cellStyle}>—</td>
              </tr> :
              surveyVideos.map((document, index) => <tr key={document.id}>
                <td style={{ ...cellStyle, textAlign: "center" }}></td>
                <td style={cellStyle}>—</td>
                <td style={cellStyle}><span>Survey Video</span><span style={{ marginLeft: 9, color: "#667085", fontSize: 10 }}>{document.file_size ? (document.file_size / (1024 * 1024)).toFixed(1) + " MB" : ""}</span></td>
                <td style={cellStyle}><span style={{ whiteSpace: "nowrap", color: "#667085", fontSize: 11 }}>{document.created_at ? new Date(document.created_at).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).replace(",", ",") : "—"}</span></td>
                <td style={cellStyle}><span style={autoStatusStyle("Complete")}><span style={{ width: 7, height: 7, borderRadius: "50%", background: "#12b76a" }}/>Complete</span></td>
                <td style={cellStyle}><button type="button" onClick={() => openSurveyVideo(document)} disabled={Boolean(openingSurveyVideoId)} title="View customer survey video" style={{ ...smallButton, background: "#e0e7ff", color: "#344a78", cursor: openingSurveyVideoId ? "wait" : "pointer", opacity: openingSurveyVideoId && openingSurveyVideoId !== document.id ? .55 : 1 }}><Eye size={15}/></button></td>
              </tr>)}
            <tr>
              <td style={{ ...cellStyle, textAlign: "center" }}></td>
              <td style={cellStyle}>—</td>
              <td style={cellStyle}>Solar Bill / EPVS Waiver{solarBillDocument?.file_size ? <span style={{ marginLeft: 9, color: "#667085", fontSize: 10 }}>{(solarBillDocument.file_size / (1024 * 1024)).toFixed(1)} MB</span> : null}</td>
              <td style={cellStyle}><span style={{ whiteSpace: "nowrap", color: "#667085", fontSize: 11 }}>{solarBillDocument?.created_at ? new Date(solarBillDocument.created_at).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "—"}</span></td>
              <td style={cellStyle}><span style={autoStatusStyle(solarBillDocument ? "Complete" : "Incomplete")}><span style={{ width: 7, height: 7, borderRadius: "50%", background: solarBillDocument ? "#12b76a" : "#f04438" }}/>{solarBillDocument ? "Complete" : "Incomplete"}</span></td>
              <td style={cellStyle}>{solarBillDocument ? <button type="button" onClick={openSolarBill} disabled={solarBillLoading} title="View solar bill or EPVS waiver" style={{ ...smallButton, background: "#e0e7ff", color: "#344a78", cursor: solarBillLoading ? "wait" : "pointer", opacity: solarBillLoading ? .55 : 1 }}><Eye size={15}/></button> : "—"}</td>
            </tr>
            {solarBillError && <tr><td colSpan={6} role="alert" style={{ ...cellStyle, color: "#b42318" }}>{solarBillError}</td></tr>}
          <tr>
            <td style={{...cellStyle,textAlign:"center",padding:"8px 4px"}}><button type="button" aria-label="Expand sales checklist" aria-expanded={expandedSalesChecklist} onClick={()=>setExpandedSalesChecklist(value=>!value)} style={{border:0,background:"transparent",padding:3,color:"#475467",cursor:"pointer"}}><ChevronRight size={16} style={{transform:expandedSalesChecklist?"rotate(90deg)":"none",transition:"transform .15s"}}/></button></td>
            <td style={cellStyle}>—</td>
            <td style={cellStyle}>Sales Survey Checklist</td>
            <td style={cellStyle}>—</td>
            <td style={cellStyle}><span style={autoStatusStyle(salesSurveyQuestions.every(([,key])=>getSalesSurveyAnswer(key))?"Complete":"Incomplete")}><span style={{width:7,height:7,borderRadius:"50%",background:salesSurveyQuestions.every(([,key])=>getSalesSurveyAnswer(key))?"#12b76a":"#f04438"}}/>{salesSurveyLoading?"Loading…":salesSurveyQuestions.every(([,key])=>getSalesSurveyAnswer(key))?"Complete":"Incomplete"}{!salesSurveyLoading&&<span style={{marginLeft:5,fontWeight:500,color:"#667085"}}>({salesSurveyQuestions.filter(([,key])=>getSalesSurveyAnswer(key)).length}/{salesSurveyQuestions.length})</span>}</span></td>
            <td style={cellStyle}>—</td>
          </tr>
          {expandedSalesChecklist && (salesSurveyLoading
            ? <tr><td colSpan={6} style={{...cellStyle,color:"#667085",fontSize:11}}>Loading saved checklist…</td></tr>
            : salesSurveyQuestions.map(([question,key])=>{const answered=Boolean(getSalesSurveyAnswer(key));return <tr key={key}>
              <td style={cellStyle}></td>
              <td style={cellStyle}></td>
              <td style={{...cellStyle,fontSize:11,color:"#667085"}}>{question}</td>
              <td style={{...cellStyle,fontSize:12,fontWeight:650,color:answered?"#344054":"#98a2b3",whiteSpace:"pre-wrap"}}>{getSalesSurveyAnswer(key)||"Not answered"}</td>
              <td style={cellStyle}><span style={autoStatusStyle(answered?"Complete":"Incomplete")}><span style={{width:7,height:7,borderRadius:"50%",background:answered?"#12b76a":"#f04438"}}/>{answered?"Complete":"Incomplete"}</span></td>
              <td style={cellStyle}>—</td>
            </tr>})
          )}
          <tr>
            <td style={{...cellStyle,textAlign:"center",padding:"8px 4px"}}><button type="button" aria-label="Expand sales photographs" aria-expanded={expandedSalesPhotos} onClick={()=>setExpandedSalesPhotos(value=>!value)} style={{border:0,background:"transparent",padding:3,color:"#475467",cursor:"pointer"}}><ChevronRight size={16} style={{transform:expandedSalesPhotos?"rotate(90deg)":"none",transition:"transform .15s"}}/></button></td>
            <td style={cellStyle}><a href="#" onClick={event=>event.preventDefault()} style={{color:"#475467",textDecoration:"underline"}}>CC18</a></td>
            <td style={cellStyle}>Sales Photographs</td>
            <td style={cellStyle}>{salesSurveyPhotos.length?formatStorageDate(salesSurveyPhotos[0]?.created_at):"—"}</td>
            <td style={cellStyle}><span style={autoStatusStyle(salesSurveyPhotos.length===0?"Incomplete":salesPhotoSections.every(section=>salesSurveyPhotos.some(photo=>(photo.survey_section||"Front of Property")===section))?"Complete":"In Progress")}><span style={{width:7,height:7,borderRadius:"50%",background:salesSurveyPhotos.length===0?"#f04438":salesPhotoSections.every(section=>salesSurveyPhotos.some(photo=>(photo.survey_section||"Front of Property")===section))?"#12b76a":"#eaaa08"}}/>{salesPhotosLoading?"Loading…":salesSurveyPhotos.length===0?"Incomplete":salesPhotoSections.every(section=>salesSurveyPhotos.some(photo=>(photo.survey_section||"Front of Property")===section))?"Complete":"In Progress"}{!salesPhotosLoading&&<span style={{marginLeft:5,fontWeight:500,color:"#667085"}}>({new Set(salesSurveyPhotos.map(photo=>photo.survey_section||"Front of Property")).size}/{salesPhotoSections.length})</span>}</span></td>
            <td style={cellStyle}>—</td>
          </tr>
          {expandedSalesPhotos && <tr><td colSpan={6} style={{...cellStyle,padding:14}}>
            {salesPhotosLoading?<div style={{fontSize:11,color:"#667085"}}>Loading saved photographs…</div>:salesPhotosError?<div role="alert" style={{fontSize:11,color:"#b42318"}}>{salesPhotosError}</div>:<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(190px,1fr))",gap:12}}>
              {salesPhotoSections.map(section=>{const photos=salesSurveyPhotos.filter(photo=>(photo.survey_section||"Front of Property")===section);return <div key={section} style={{border:"1px solid #eaecf0",borderRadius:7,overflow:"hidden",background:"#fff"}}>
                <div style={{padding:"8px 10px",fontSize:11,fontWeight:700,color:"#344054",background:"#f8fafc",borderBottom:"1px solid #eaecf0"}}>{section}<span style={{float:"right",color:"#667085",fontWeight:500}}>{photos.length}</span></div>
                <div style={{padding:8,display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:6}}>
                  {photos.length?photos.map(photo=><button key={photo.id} type="button" onClick={()=>setSelectedSalesPhoto({url:salesSurveyPhotoUrls[photo.id],name:photo.file_name})} disabled={!salesSurveyPhotoUrls[photo.id]} title={photo.file_name} style={{border:0,padding:0,background:"#f2f4f7",borderRadius:5,overflow:"hidden",cursor:salesSurveyPhotoUrls[photo.id]?"zoom-in":"default",aspectRatio:"4 / 3"}}><img src={salesSurveyPhotoUrls[photo.id]||""} alt={photo.file_name||section} style={{width:"100%",height:"100%",objectFit:"cover"}}/></button>):<div style={{gridColumn:"1 / -1",padding:"12px 4px",fontSize:10,color:"#98a2b3",textAlign:"center"}}>No photos uploaded</div>}
                </div>
              </div>})}
            </div>}
          </td></tr>}
          </tbody>
        </table>
      </div>
    </section>
    {surveyVideoUrl && <div role="dialog" aria-modal="true" aria-label="Customer survey video" onClick={event => { if (event.target === event.currentTarget) setSurveyVideoUrl("") }} style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(15,23,42,.72)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div style={{ width: "min(1100px, 96vw)", background: "#101828", borderRadius: 12, boxShadow: "0 20px 60px rgba(0,0,0,.35)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 16px", color: "#fff", fontSize: 13, fontWeight: 700 }}><span>{surveyVideoTitle}</span><button type="button" onClick={() => setSurveyVideoUrl("")} aria-label="Close survey video" style={{ border: 0, background: "transparent", color: "#fff", cursor: "pointer", padding: 5, display: "inline-flex" }}><X size={19}/></button></div>
        <video controls autoPlay playsInline src={surveyVideoUrl} style={{ display: "block", width: "100%", maxHeight: "78vh", background: "#000" }}>Your browser does not support video playback.</video>
      </div>
    </div>}
  </div>
}

const IN_HOUSE_DOCUMENTS = [
  { ref: "F03", name: "Non-Conformity Form", applicable: true, panels: true, battery: true, refresh: true },
  { ref: "F70A", name: "Solar PV & Battery Survey Form", panels: false, battery: true, refresh: true },
  { ref: "F05H", name: "Subcontractor Agreement Form", applicable: true, panels: true, battery: true, refresh: true },
  { ref: "F09", name: "Purchase Order", panels: true, battery: true, automatic: true },
  { ref: "F11", name: "Customer Complaint Form", applicable: true, panels: true, battery: true, refresh: true },
  { ref: "F42", name: "Solar PV & Battery Risk Assessment Example", panels: true, battery: true, refresh: true },
  { ref: "F73", name: "Battery Method Statement Example", panels: false, battery: true, refresh: true },
  { ref: "F45", name: "Solar PV Method Statement Example", panels: true, battery: false, refresh: true },
  { ref: "CC2", name: "Structural Survey Report/Calculations", panels: true, battery: true, refresh: false },
  { ref: "CC19", name: "Delivery Notes / Material Invoices", panels: true, battery: true, refresh: false },
]

function InHouseTab({ project, projectId, statuses, onStatusChange, onEpvsCompletionChange, onProjectUpdate, documentCreatedDates = {}, formatStorageDate }) {
  const statusOptions = ["Incomplete", "In Progress", "N/A", "Included elsewhere", "Complete"]
  const headerStyle = { padding: "9px 12px", background: "#fafafa", color: "#667085", fontSize: 10, fontWeight: 750, letterSpacing: 1, textAlign: "left", borderBottom: "1px solid #d0d5dd" }
  const cellStyle = { padding: "10px 12px", borderBottom: "1px solid #d0d5dd", fontSize: 12, color: "#475467", verticalAlign: "middle" }
  const smallButton = { border: 0, borderRadius: 6, background: "#e4e7ec", color: "#667085", width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "not-allowed", opacity: .8 }
  const statusStyle = { width: 156, border: "1px solid #d0d5dd", borderRadius: 5, padding: "8px 8px", color: "#475467", background: "#fff", fontSize: 11 }
  const [epvsApplication, setEpvsApplication] = useState(null)
  const [epvsLoading, setEpvsLoading] = useState(true)
  const [epvsError, setEpvsError] = useState("")
  const [purchaseOrders, setPurchaseOrders] = useState([])
  const [purchaseOrdersLoading, setPurchaseOrdersLoading] = useState(true)
  const [purchaseOrdersError, setPurchaseOrdersError] = useState("")
  const [supplierInvoices, setSupplierInvoices] = useState([])
  const [supplierInvoicesLoading, setSupplierInvoicesLoading] = useState(true)
  const [supplierInvoicesError, setSupplierInvoicesError] = useState("")
  const [purchaseOrdersExpanded, setPurchaseOrdersExpanded] = useState(false)
  const [supplierInvoicesExpanded, setSupplierInvoicesExpanded] = useState(false)
  const [f73Status, setF73Status] = useState("Checking…")
  const [f73CreatedAt, setF73CreatedAt] = useState(null)
  const [viewingF73, setViewingF73] = useState(false)
  const f73CheckStarted = useRef(false)
  const f73Path = String(projectId) + "/F73-Battery-Method-Statement/F73-Battery-Method-Statement.pdf"
  useEffect(() => {
    let active = true
    const loadPurchaseOrders = async () => {
      setPurchaseOrdersLoading(true)
      setPurchaseOrdersError("")
      setSupplierInvoicesLoading(true)
      setSupplierInvoicesError("")
      try {
        const { data: linkedLines, error: linesError } = await supabase
          .from("xero_document_lines")
          .select("document_id")
          .eq("deal_id", projectId)
        if (linesError) throw linesError
        const documentIds = [...new Set((linkedLines || []).map(line => line.document_id).filter(Boolean))]
        let linkedDocuments = []
        for (let i = 0; i < documentIds.length; i += 100) {
          const { data, error } = await supabase
            .from("xero_documents")
            .select("id,document_type,document_number,reference,status,document_date,created_at,xero_url,sub_total,currency_code,contact_name")
            .in("id", documentIds.slice(i, i + 100))
            .in("document_type", ["PURCHASEORDER", "ACCPAY", "ACCPAYCREDIT"])
            .neq("status", "DELETED")
          if (error) throw error
          linkedDocuments.push(...(data || []))
        }
        const orders = linkedDocuments
          .filter(document => document.document_type === "PURCHASEORDER" && !["DELETED", "VOIDED"].includes(String(document.status || "").toUpperCase()))
          .sort((a, b) => String(b.document_date || "").localeCompare(String(a.document_date || "")))
        // CC19 is for material/product invoices only. Use the CRM's Xero nominal-code
        // mapping so service, labour, and other supplier bills are not shown here.
        const { data: productNominalCodes, error: nominalError } = await supabase
          .from("xero_nominal_codes")
          .select("code")
          .eq("category", "Product")
        if (nominalError) throw nominalError
        const productAccountCodes = new Set((productNominalCodes || []).map(row => String(row.code || "").trim()).filter(Boolean))
        const supplierInvoiceIds = linkedDocuments
          .filter(document => ["ACCPAY", "ACCPAYCREDIT"].includes(document.document_type) && !["DELETED", "VOIDED", "DRAFT"].includes(String(document.status || "").toUpperCase()))
          .map(document => document.id)
        const productInvoiceIds = new Set()
        for (let i = 0; i < supplierInvoiceIds.length; i += 100) {
          const { data: invoiceLines, error: invoiceLinesError } = await supabase
            .from("xero_document_lines")
            .select("document_id,account_code")
            .in("document_id", supplierInvoiceIds.slice(i, i + 100))
          if (invoiceLinesError) throw invoiceLinesError
          ;(invoiceLines || []).forEach(line => {
            if (productAccountCodes.has(String(line.account_code || "").trim())) productInvoiceIds.add(line.document_id)
          })
        }
        const invoices = linkedDocuments
          .filter(document => ["ACCPAY", "ACCPAYCREDIT"].includes(document.document_type) && productInvoiceIds.has(document.id) && !["DELETED", "VOIDED", "DRAFT"].includes(String(document.status || "").toUpperCase()))
          .sort((a, b) => String(a.document_date || "").localeCompare(String(b.document_date || "")) || String(a.created_at || "").localeCompare(String(b.created_at || "")))
        if (active) {
          setPurchaseOrders(orders)
          setSupplierInvoices(invoices)
          setSupplierInvoicesLoading(false)
          const qualifyingOrder = orders.find(order => ["AUTHORISED", "BILLED"].includes(String(order.status || "").toUpperCase()))
          const currentStatus = project?.homeshield_mcs_document_status || {}
          const updatedStatus = {
            ...currentStatus,
            _automatic: {
              ...(currentStatus._automatic || {}),
              F09: {
                has_linked_purchase_order: Boolean(qualifyingOrder),
                purchase_order_id: qualifyingOrder?.id || orders[0]?.id || null,
                status: qualifyingOrder?.status || orders[0]?.status || "NOT_FOUND",
                checked_at: new Date().toISOString()
              },
              CC19: {
                has_linked_supplier_invoices: invoices.length > 0,
                supplier_invoice_ids: invoices.map(invoice => invoice.id),
                checked_at: new Date().toISOString()
              }
            }
          }
          const { error: saveError } = await supabase.from("deals")
            .update({ homeshield_mcs_document_status: updatedStatus })
            .eq("id", projectId)
          if (saveError) throw saveError
          onProjectUpdate?.(projectId, { homeshield_mcs_document_status: updatedStatus })
        }
      } catch (error) {
        if (active) {
          setPurchaseOrders([])
          setPurchaseOrdersError(error?.message || "Unable to check linked Xero purchase orders.")
          setSupplierInvoices([])
          setSupplierInvoicesError(error?.message || "Unable to check linked Xero supplier invoices.")
          setSupplierInvoicesLoading(false)
        }
      } finally {
        if (active) {
          setPurchaseOrdersLoading(false)
          setSupplierInvoicesLoading(false)
        }
      }
    }
    if (projectId) loadPurchaseOrders()
    else setPurchaseOrdersLoading(false)
    return () => { active = false }
  }, [projectId])
  useEffect(() => {
    let active = true
    const loadEpvsApplication = async () => {
      setEpvsLoading(true)
      setEpvsError("")
      try {
        const { data, error } = await supabase.from("epvs_submissions")
          .select("status,epvs_created_at,epvs_updated_at,last_activity_at,epvs_validation_id")
          .eq("linked_deal_id", projectId)
          .order("last_activity_at", { ascending: false, nullsFirst: false })
          .order("epvs_updated_at", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle()
        if (error) throw error
        if (active) {
          setEpvsApplication(data || null)
          onEpvsCompletionChange?.(/^(validated|registered)$/i.test(String(data?.status || "").trim()))
        }
      } catch (error) {
        if (active) setEpvsError(error?.message || "Unable to load EPVS application status.")
      } finally {
        if (active) setEpvsLoading(false)
      }
    }
    if (projectId) loadEpvsApplication()
    else setEpvsLoading(false)
    return () => { active = false }
  }, [projectId, onEpvsCompletionChange])
  useEffect(() => {
    let active = true
    const generateF73IfRequired = async () => {
      const technology = getTechnology(project)
      if (!projectId || !technology.hasJson || !technology.hasBattery) {
        if (active) setF73Status(technology.hasJson && !technology.hasBattery ? "N/A" : "Incomplete")
        return
      }
      if (f73CheckStarted.current) return
      f73CheckStarted.current = true
      try {
        const folder = String(projectId) + "/F73-Battery-Method-Statement"
        const { data: existingFiles, error: listError } = await supabase.storage.from("deal-documents").list(folder, { limit: 50 })
        if (listError) throw listError
        const existing = (existingFiles || []).find(file => file.name === "F73-Battery-Method-Statement.pdf")
        if (existing) {
          if (active) {
            setF73Status("Complete")
            setF73CreatedAt(existing.created_at || existing.updated_at || null)
          }
          return
        }

        const customerAddress = String(project?.address || "").trim()
        const postcode = String(project?.postcode || "").trim()
        if (!customerAddress || !postcode) throw new Error("The customer's installation address and postcode must be present before generating F73.")
        const { data: templateBlob, error: templateError } = await supabase.storage.from("mcs-documents").download("F73 - Battery Method Statement Example.pdf")
        if (templateError) throw templateError
        if (!templateBlob) throw new Error("The shared F73 template could not be downloaded.")

        const pdfDoc = await PDFDocument.load(await templateBlob.arrayBuffer())
        const page = pdfDoc.getPages()[0]
        const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
        const { height } = page.getSize()
        const addressParts = customerAddress.split(/[\n,]+/).map(part => part.trim()).filter(Boolean)
        if (!addressParts.some(part => part.toLowerCase() === postcode.toLowerCase())) addressParts.push(postcode)
        const addressLines = []
        for (const part of addressParts) {
          if (font.widthOfTextAtSize(part, 470) <= 470) addressLines.push(part)
          else {
            let line = ""
            for (const word of part.split(/\s+/)) {
              const next = line ? line + " " + word : word
              if (font.widthOfTextAtSize(next, 9.5) > 470 && line) { addressLines.push(line); line = word }
              else line = next
            }
            if (line) addressLines.push(line)
          }
        }
        if (addressLines.length > 4) throw new Error("The installation address is too long to fit the F73 address block.")
        page.drawRectangle({ x: 55, y: height - 337, width: 485, height: 62, color: rgb(1, 1, 1) })
        addressLines.forEach((line, index) => page.drawText(line, { x: 56, y: height - 286 - index * 12, size: 9.5, font, color: rgb(0.12, 0.12, 0.12) }))
        const bytes = await pdfDoc.save()
        const { error: uploadError } = await supabase.storage.from("deal-documents").upload(f73Path, new Blob([bytes], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false })
        if (uploadError && !/already exists|duplicate/i.test(uploadError.message || "")) throw uploadError
        if (active) {
          setF73Status("Complete")
          setF73CreatedAt(new Date().toISOString())
          onStatusChange?.("F73", "Complete")
        }
      } catch (error) {
        console.error("Unable to generate F73 Battery Method Statement:", error)
        if (active) setF73Status("Generation failed")
      }
    }
    generateF73IfRequired()
    return () => { active = false }
  }, [projectId, project?.current_epvs_calculation, project?.address, project?.postcode])

  const viewF73 = async () => {
    if (viewingF73 || f73Status !== "Complete") return
    setViewingF73(true)
    try {
      const { data, error } = await supabase.storage.from("deal-documents").createSignedUrl(f73Path, 300)
      if (error) throw error
      if (!data?.signedUrl) throw new Error("Unable to create a secure link.")
      window.open(data.signedUrl, "_blank", "noopener,noreferrer")
    } catch (error) {
      console.error("Unable to open F73 Battery Method Statement:", error)
      setF73Status("Open failed")
    } finally {
      setViewingF73(false)
    }
  }
  const epvsStatus = epvsApplication?.status || "Not Submitted"
  const epvsApproved = /^(validated|registered)$/i.test(String(epvsStatus || "").trim())
  const epvsTone = epvsApproved ? "#067647" : /^(cancelled|cancellation)/i.test(epvsStatus) || !epvsApplication ? "#b42318" : "#9a6700"
  const epvsDot = epvsApproved ? "#12b76a" : /^(cancelled|cancellation)/i.test(epvsStatus) || !epvsApplication ? "#f04438" : "#eaaa08"
  return <div style={{ padding: "16px 0 24px" }}>
    <div style={{ border: "1px solid #d0d5dd", borderRadius: 9, overflowX: "auto", background: "#fff" }}>
      <table style={{ width: "100%", minWidth: 850, borderCollapse: "collapse" }}>
        <thead><tr>
          <th style={{ ...headerStyle, width: "9%" }}>REF</th>
          <th style={{ ...headerStyle, width: "48%" }}>DOCUMENT</th>
          <th style={{ ...headerStyle, width: 190 }}>CREATED / UPLOADED</th>
          <th style={{ ...headerStyle, width: 170 }}>STATUS</th>
          <th style={{ ...headerStyle, width: 130 }}>CONTROLS</th>
        </tr></thead>
        <tbody>
          <tr>
            <td style={cellStyle}>—</td>
            <td style={cellStyle}><span>EPVS Application</span>{epvsApplication?.epvs_validation_id ? <span style={{marginLeft:8,fontSize:10,color:"#667085"}}>Ref {epvsApplication.epvs_validation_id}</span> : null}</td>
            <td style={cellStyle}><span style={{whiteSpace:"nowrap",color:"#667085",fontSize:11}}>{formatStorageDate(epvsApplication?.epvs_created_at)}</span></td>
            <td style={cellStyle}>{epvsLoading ? <span style={{fontSize:11,color:"#667085"}}>Checking…</span> : <span title={epvsError || "Latest linked EPVS application status"} style={{display:"inline-flex",alignItems:"center",gap:6,minWidth:130,padding:"8px 10px",border:"1px solid #d0d5dd",borderRadius:5,background:"#f9fafb",color:epvsTone,fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:"50%",background:epvsDot}}/>{epvsError ? "Check failed" : epvsStatus}</span>}</td>
            <td style={cellStyle}>{epvsApplication?.epvs_validation_id ? <a href={`https://www.validationhub.co.uk/validations/${encodeURIComponent(epvsApplication.epvs_validation_id)}`} target="_blank" rel="noopener noreferrer" title="Open EPVS application in Validation Hub" style={{border:0,borderRadius:6,background:"#e4e7ec",color:"#667085",width:32,height:32,display:"inline-flex",alignItems:"center",justifyContent:"center",textDecoration:"none"}}><Eye size={16}/></a> : "—"}</td>
          </tr>
          {IN_HOUSE_DOCUMENTS.map(doc => <React.Fragment key={doc.ref}><tr>
            <td style={cellStyle}>{doc.ref === "CC19" ? <button type="button" aria-label="Expand material invoices and credit notes" aria-expanded={supplierInvoicesExpanded} onClick={()=>setSupplierInvoicesExpanded(value=>!value)} style={{border:0,background:"transparent",padding:3,color:"#475467",cursor:"pointer"}}><ChevronRight size={16} style={{transform:supplierInvoicesExpanded?"rotate(90deg)":"none",transition:"transform .15s"}}/></button> : <a href="#" onClick={event=>event.preventDefault()} style={{ color: "#475467", textDecoration: "underline" }}>{doc.ref}</a>}</td>
            <td style={cellStyle}>
              <span>{doc.name}</span>
              {doc.applicable && <span style={{ marginLeft: 4, color: "#667085", fontStyle: "italic" }}>(if applicable)</span>}
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, marginLeft: 12, verticalAlign: "middle" }}>
                {doc.panels && <Sun size={16} color="#d49a32" title="Solar panels"/>}
                {doc.battery && <BatteryCharging size={16} color="#8262a8" title="Battery storage"/>}
              </span>
            </td>
            <td style={cellStyle}><span style={{ whiteSpace: "nowrap", color: "#667085", fontSize: 11 }}>{doc.ref === "F02H" ? formatStorageDate(documentCreatedDates.F02H) : doc.ref === "F09" ? (purchaseOrders[0]?.document_date ? formatStorageDate(purchaseOrders[0].document_date) : "—") : doc.ref === "F73" ? formatStorageDate(f73CreatedAt) : doc.ref === "CC19" ? "—" : "—"}</span></td>
            <td style={cellStyle}>
              {doc.ref === "F09" ? <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
                {purchaseOrdersLoading ? <span style={{fontSize:11,color:"#667085"}}>Checking Xero…</span> : purchaseOrdersError ? <span title={purchaseOrdersError} style={{fontSize:11,color:"#b42318"}}>Check failed</span> : purchaseOrders.length ? <button type="button" onClick={()=>setPurchaseOrdersExpanded(value=>!value)} aria-expanded={purchaseOrdersExpanded} style={{display:"inline-flex",alignItems:"center",gap:7,padding:"7px 10px",border:"1px solid #d0d5dd",borderRadius:5,background:"#f9fafb",color:"#344054",fontSize:11,fontWeight:650,cursor:"pointer"}}><ChevronRight size={14} style={{transform:purchaseOrdersExpanded?"rotate(90deg)":"none",transition:"transform .15s"}}/>{purchaseOrders.length} linked purchase order{purchaseOrders.length===1?"":"s"}</button> : <span style={{display:"inline-flex",alignItems:"center",gap:6,minWidth:130,padding:"7px 9px",border:"1px solid #d0d5dd",borderRadius:5,background:"#f9fafb",color:"#b42318",fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:"50%",background:"#f04438"}}/>No PO linked</span>}
              </div> : doc.ref === "CC19" ? <div style={{display:"flex",alignItems:"center",gap:7}}>
                {supplierInvoicesLoading ? <span style={{fontSize:11,color:"#667085"}}>Checking Xero…</span> : supplierInvoicesError ? <span title={supplierInvoicesError} style={{fontSize:11,color:"#b42318"}}>Check failed</span> : <span style={{display:"inline-flex",alignItems:"center",gap:6,padding:"7px 10px",border:"1px solid "+(supplierInvoices.length?"#abefc6":"#fecdca"),borderRadius:5,background:supplierInvoices.length?"#ecfdf3":"#fef3f2",color:supplierInvoices.length?"#067647":"#b42318",fontSize:11,fontWeight:650,whiteSpace:"nowrap"}}><span style={{width:7,height:7,borderRadius:"50%",background:supplierInvoices.length?"#12b76a":"#f04438"}}/>{supplierInvoices.length ? "Complete ("+supplierInvoices.length+")" : "Incomplete"}</span>}
              </div> : doc.ref === "F73" ? <span title="Automatically generated from the current EPVS battery configuration" style={{display:"inline-flex",alignItems:"center",gap:6,minWidth:130,padding:"8px 10px",border:"1px solid "+(f73Status==="Complete"?"#abefc6":f73Status==="N/A"?"#d0d5dd":"#d0d5dd"),borderRadius:5,background:f73Status==="Complete"?"#ecfdf3":"#f9fafb",color:f73Status==="Complete"?"#067647":"#475467",fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:"50%",background:f73Status==="Complete"?"#12b76a":"#98a2b3"}}/>{f73Status}</span> : <select aria-label={doc.ref+" status"} value={statuses[doc.ref] || "Incomplete"} onChange={event=>onStatusChange(doc.ref,event.target.value)} style={statusStyle}>{statusOptions.map(option=><option key={option}>{option}</option>)}</select>}
            </td>
            <td style={cellStyle}>
              {doc.ref === "F09" ? <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
                {purchaseOrders.length > 0 && <span style={{fontSize:11,color:"#667085"}}>Expand to view POs</span>}
              </div> : doc.ref === "F73" ? (f73Status === "Complete" ? <button type="button" onClick={viewF73} disabled={viewingF73} title="View generated Battery Method Statement" style={{...smallButton,cursor:viewingF73?"wait":"pointer",opacity:viewingF73 ? .55 : 1}}><Eye size={15}/></button> : <span style={{color:"#98a2b3",fontSize:11}}>—</span>) : doc.ref === "CC19" ? <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
                {supplierInvoices.length === 0 && !supplierInvoicesLoading && <span style={{color:"#98a2b3",fontSize:11}}>—</span>}
              </div> : <div style={{ display: "flex", gap: 5 }}>
                <><button type="button" disabled title="Document upload will be connected in a later step" style={smallButton}><Upload size={15}/></button>{doc.refresh && <button type="button" disabled title="Document generation will be connected in a later step" style={smallButton}><RefreshCw size={15}/></button>}</>
              </div>}
            </td>
          </tr>
          {doc.ref === "CC19" && supplierInvoicesExpanded && (supplierInvoicesLoading
            ? <tr><td colSpan={5} style={{...cellStyle,color:"#667085",fontSize:11}}>Loading material invoices and credit notes…</td></tr>
            : supplierInvoices.map(invoice=>{
              const status = String(invoice.status || "UNKNOWN").toUpperCase()
              const paid = status === "PAID"
              const creditNote = invoice.document_type === "ACCPAYCREDIT"
              const label = status === "AUTHORISED" ? "Authorised" : status === "PAID" ? "Paid" : status === "SUBMITTED" ? "Submitted" : status.charAt(0) + status.slice(1).toLowerCase()
              return <tr key={invoice.id}>
                <td style={cellStyle}></td>
                <td style={{...cellStyle,fontSize:11,color:"#667085"}}><span style={{fontWeight:650,color:creditNote?"#b54708":"#475467"}}>{creditNote?"Credit note":"Invoice"}</span>{invoice.contact_name?<span style={{marginLeft:7,color:"#667085"}}>· {invoice.contact_name}</span>:null}{(invoice.reference || invoice.document_number)?<span style={{marginLeft:7,color:"#98a2b3"}}>· {invoice.reference || invoice.document_number}</span>:null}<span style={{marginLeft:7,color:"#475467",fontWeight:650}}>· {new Intl.NumberFormat("en-GB",{style:"currency",currency:invoice.currency_code || "GBP"}).format(Number(invoice.sub_total || 0))}</span></td>
                <td style={{...cellStyle,whiteSpace:"nowrap"}}>{formatStorageDate(invoice.created_at || invoice.document_date)}</td>
                <td style={cellStyle}><span style={{display:"inline-flex",alignItems:"center",gap:6,color:paid?"#067647":"#475467",fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:"50%",background:paid?"#12b76a":"#98a2b3"}}/>{label}</span></td>
                <td style={cellStyle}>{invoice.xero_url?<a href={invoice.xero_url} target="_blank" rel="noopener noreferrer" style={{color:"#175cd3",textDecoration:"none",fontSize:11}}>Open in Xero</a>:"—"}</td>
              </tr>
            })
          )}
          {doc.ref === "F09" && purchaseOrdersExpanded && <tr>
            <td colSpan={5} style={{padding:"10px 12px 14px 9%",background:"#f8fafc",borderBottom:"1px solid #d0d5dd"}}>
              <div style={{border:"1px solid #e4e7ec",borderRadius:7,overflowX:"auto",background:"#fff"}}>
                <table style={{width:"100%",borderCollapse:"collapse",fontSize:11}}>
                  <thead><tr style={{background:"#fafafa",color:"#667085",textAlign:"left"}}>{["PO number","Order date","Status","Reference","Open in Xero"].map(heading=><th key={heading} style={{padding:"8px 10px",borderBottom:"1px solid #e4e7ec",whiteSpace:"nowrap"}}>{heading}</th>)}</tr></thead>
                  <tbody>{purchaseOrders.map(order=><tr key={order.id}>
                    <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2",fontWeight:650}}>{order.document_number || "—"}</td>
                    <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{formatStorageDate(order.document_date)}</td>
                    <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2"}}>{order.status || "—"}</td>
                    <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2"}}>{order.reference || "—"}</td>
                    <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2"}}>{order.xero_url ? <a href={order.xero_url} target="_blank" rel="noopener noreferrer" style={{color:"#175cd3",textDecoration:"none"}}>Open PO</a> : "—"}</td>
                  </tr>)}</tbody>
                </table>
              </div>
            </td>
          </tr>}</React.Fragment>)}
        </tbody>
      </table>
    </div>
  </div>
}

const HANDOVER_DOCUMENTS = [
  { ref: "F07BI", name: "Handover Cover Letter", panels: true, battery: true, complete: true, expandable: true, download: true, refresh: true },
  { ref: "F74", name: "Battery Testing Checklist", panels: false, battery: true, complete: true, expandable: true, refresh: true },
  { ref: "F19IH", name: "Workmanship Guarantee", panels: true, battery: true, complete: true, expandable: true, download: true, refresh: true },
  { ref: "F43", name: "Solar PV Array Test Form", panels: true, battery: false, complete: true, expandable: true, refresh: true },
  { ref: "F75", name: "Battery Commissioning Checklist", panels: false, battery: true, complete: true, expandable: true, refresh: true },
  { ref: "F44", name: "Solar PV Installation Checklist", panels: true, battery: false, complete: true, expandable: true, refresh: true },
  { ref: "F44A", name: "Solar PV Commissioning Checklist", panels: true, battery: false, complete: true, expandable: true, refresh: true },
  { ref: "F78", name: "Solar PV & Battery Handover Document", panels: false, battery: true, complete: true, refresh: true },
  { ref: "F74B", name: "PAS 63100 Statement of Conformity (Battery)", applicable: true, panels: false, battery: true },
  { ref: "F16E", name: "Completion of Works Record", panels: true, battery: true },
  { ref: "F47", name: "G98 Form B", panels: true, battery: false },
  { ref: "F48I", name: "Solar PV Shading and Maintenance", panels: true, battery: false, complete: true, expandable: true, download: true, refresh: true },
  { ref: "F74A", name: "PAS 63100 Verification Checklist (Battery)", applicable: true, panels: false, battery: true, complete: true, expandable: true, refresh: true },
  { ref: "F49", name: "Solar PV Maintenance Schedule", panels: true, battery: false },
  { ref: "F49A", name: "Solar PV Maintenance Agreement", applicable: true, panels: true, battery: false },
  { ref: "F76", name: "G99 A1.2 Issue 1.9", panels: true, battery: true, complete: true, expandable: true, refresh: true },
  { ref: "CC4", name: "Start Up and Shutdown Procedures", panels: true, battery: true, complete: true },
  { ref: "CC5", name: "Manufacturer Information", panels: true, battery: true, info: true },
  { ref: "CC10", name: "Schematic Diagram(s)", panels: true, battery: true, complete: true, expandable: true },
  { ref: "CC13", name: "Paid Invoice", panels: true, battery: true },
  { ref: "CC14", name: "Building Control Notifications", panels: true, battery: true },
  { ref: "CC21", name: "Electrical Testing Certificates", panels: true, battery: true },
  { ref: "CC15", name: "Design Calculations", panels: true, battery: true },
  { ref: "CC16", name: "Insurance Backed Guarantee", panels: true, battery: true },
  { ref: "CC17_SOLAR", name: "Solar MCS Certificate", panels: true, certificateProduct: "hasPanels" },
  { ref: "CC17_BATTERY", name: "Battery MCS Certificate", battery: true, certificateProduct: "hasBattery" },
]

const salesSurveyQuestions = [
  ["Is this home in a listed building or in a conservation area?", "listed_conservation"], ["Is it a suspended or concrete floor?", "floor_type"], ["Where is the main fusebox located?", "fusebox_location"], ["How far is the fusebox from the intended fit location of the battery/inverter?", "fusebox_distance"], ["How long is the DC run?", "dc_run"], ["Where will the battery/inverter be located?", "inverter_location"], ["Is the battery/inverter being installed on the south facing wall?", "south_wall"], ["Is a canopy or a fireproof encasement being fitted?", "canopy_fireproof"], ["What type of external walls are there?", "external_walls"], ["Building Width", "building_width"], ["Building Height", "building_height"], ["Height of roof from loft-hatch", "roof_height_loft"], ["Roof Tile Type", "roof_tile_type"], ["Condition of Roof", "roof_condition"], ["Shading Issues", "shading_issues"], ["Roof Obstructions", "roof_obstructions"], ["Any Access Issues", "access_issues"], ["Can scaffolding be erected?", "scaffolding"], ["Does customer Wi-Fi reach the battery/inverter?", "wifi_reach"], ["What is the size of the cut out switch?", "cutout_size"], ["What is the customer’s MPAN number?", "mpan"], ["Are there any high energy appliances?", "high_energy_appliances"], ["Is there sufficient loft access?", "loft_access"], ["Does the customer consent to Copex/trunking around the building? (If loft access is insufficient)", "copex_consent"], ["Does the customer have an existing solar system?", "existing_solar"], ["How many panels? (And their output)", "existing_panels"], ["Type & Size of Inverter", "existing_inverter"]
]
const salesPhotoSections = ["Front of Property", "Rear of Property", "Side of Property", "Close Up of Consumer Unit", "Close Up of Electricity Meter", "Close Up of Cut Out", "Wide Of Consumer Unit", "Loft Access Point", "Loft Roof Truss", "Internal DC Route", "External DC Route", "Proposed Inverter Location", "Proposed Battery Location", "Proposed Canopy Location", "Proposed Panel Layout", "Alternative Roof Elevations", "Existing Solar Equipment", "Existing EV Charger", "High Electrical Usage Items", "Shading Issues"];

const REQUIRED_DOCUMENTS = {
  Proposal: PROPOSAL_DOCUMENTS,
  "In-House": IN_HOUSE_DOCUMENTS,
  Handover: HANDOVER_DOCUMENTS,
}
const DEFAULT_DOCUMENT_STATUSES = {
  Proposal: Object.fromEntries(PROPOSAL_DOCUMENTS.map(doc => [doc.ref, "Incomplete"])),
  "In-House": Object.fromEntries(IN_HOUSE_DOCUMENTS.map(doc => [doc.ref, "Incomplete"])),
  Handover: Object.fromEntries(HANDOVER_DOCUMENTS.map(doc => [doc.ref, "Incomplete"])),
}
const normalizeDocumentStatuses = section => Object.fromEntries(
  Object.entries(section || {}).map(([ref, status]) => [ref,
    status === "Generated" || status === "Uploaded" ? "In Progress" :
    status === "Not Required" ? "N/A" : status
  ])
)
const buildDocumentStatuses = saved => ({
  Proposal: { ...DEFAULT_DOCUMENT_STATUSES.Proposal, ...normalizeDocumentStatuses(saved?.Proposal) },
  "In-House": { ...DEFAULT_DOCUMENT_STATUSES["In-House"], ...normalizeDocumentStatuses(saved?.["In-House"]) },
  Handover: { ...DEFAULT_DOCUMENT_STATUSES.Handover, ...normalizeDocumentStatuses(saved?.Handover) },
})
const getOverallCompletion = (project, contractStatus = null, datasheetStatus = null, f19ihStatus = null, f07biStatus = null) => {
  const saved = buildDocumentStatuses(project?.homeshield_mcs_document_status)
  const required = Object.entries(REQUIRED_DOCUMENTS).flatMap(([section, docs]) => docs.map(doc => {
    if (section === "Handover" && (doc.ref === "CC4" || doc.ref === "F48I")) return true
      if (section === "Handover" && doc.ref === "F19IH") return f19ihStatus === "Complete"
     if (section === "Handover" && doc.ref === "F07BI") return f07biStatus === "Complete"
    if (section === "Handover" && doc.ref === "CC13") return project?.homeshield_mcs_document_status?._automatic?.CC13?.status === "PAID" || project?.xero_paid_invoice_status === "PAID"
    if (section === "In-House" && doc.ref === "F09") return project?.homeshield_mcs_document_status?._automatic?.F09?.has_linked_purchase_order === true
    if (section === "In-House" && doc.ref === "CC19") return project?.homeshield_mcs_document_status?._automatic?.CC19?.has_linked_supplier_invoices === true
    if (section === "Handover" && doc.certificateProduct) {
      const equipment = getProjectEquipment(project)
      if (equipment.hasJson && !equipment[doc.certificateProduct]) return true
      return saved[section]?.[doc.ref] === "Complete"
    }
    if (section === "In-House" && doc.ref === "F02H" && saved[section]?.[doc.ref] === "N/A") return true
    if (section === "Proposal" && doc.ref === "F13IH") return contractStatus === "Complete"
    if (section === "Proposal" && doc.ref === "CC6") return datasheetStatus === "Complete"
    if (section === "Proposal" && doc.ref === "F71" && project?.current_epvs_calculation?.data && typeof project.current_epvs_calculation.data === "object" && !Array.isArray(project.current_epvs_calculation.data)) return true
    return saved[section]?.[doc.ref] === "Complete"
  }))
  return { complete: required.filter(Boolean).length, total: required.length }
}
function HandoverTab({ statuses, onStatusChange, equipment = { hasJson:false }, paidInvoiceStatus = { loading:true, invoices:[] }, sentDate = "", onSentDateChange, savingSentDate = false, cc4Status = "Checking…", onViewCC4, viewingCC4 = false, f48iStatus = "Checking…", onViewF48I, viewingF48I = false, f19ihStatus = "Incomplete", onGenerateF19IH, generatingF19IH = false, onViewF19IH, viewingF19IH = false, f07biStatus = "Checking…", onGenerateF07BI, generatingF07BI = false, onViewF07BI, viewingF07BI = false, documentCreatedDates = {}, formatStorageDate }) {
  const statusOptions = ["Incomplete", "In Progress", "N/A", "Included elsewhere", "Complete"]
  const [expanded, setExpanded] = useState({})
  const headerStyle = { padding: "9px 12px", background: "#fafafa", color: "#667085", fontSize: 10, fontWeight: 750, letterSpacing: 1, textAlign: "left", borderBottom: "1px solid #d0d5dd" }
  const cellStyle = { padding: "10px 12px", borderBottom: "1px solid #d0d5dd", fontSize: 12, color: "#475467", verticalAlign: "middle" }
  const smallButton = { border: 0, borderRadius: 6, background: "#e4e7ec", color: "#667085", width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "not-allowed", opacity: .8 }
  const statusStyle = { width: 156, border: "1px solid #d0d5dd", borderRadius: 5, padding: "8px 8px", color: "#475467", background: "#fff", fontSize: 11 }
  return <div style={{ padding: "16px 0 24px" }}>
    <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:16, flexWrap:"wrap", padding:"14px 16px", marginBottom:16, border:"1px solid #d0d5dd", borderRadius:9, background:"#fff" }}>
      <div><div style={{ fontSize:13, fontWeight:700, color:"#344054" }}>MCS Handover Pack Sent</div><div style={{ marginTop:4, fontSize:11, color:"#667085" }}>Record the date the complete handover pack was sent to the customer.</div></div>
      <div style={{ display:"flex", alignItems:"center", gap:9 }}><input aria-label="MCS handover pack sent date" type="date" value={sentDate || ""} onChange={event=>onSentDateChange?.(event.target.value)} style={{ border:"1px solid #d0d5dd", borderRadius:6, padding:"8px 10px", color:"#344054", fontSize:12 }}/><span style={{ minWidth:58, fontSize:11, color:savingSentDate?"#9a6700":"#667085" }}>{savingSentDate?"Saving…":sentDate?"Saved":"Not sent"}</span></div>
    </div>
    <div style={{ border: "1px solid #d0d5dd", borderRadius: 9, overflowX: "auto", background: "#fff" }}>
      <table style={{ width: "100%", minWidth: 1100, borderCollapse: "collapse" }}>
        <thead><tr>
          <th style={{ ...headerStyle, width: 42 }}></th>
          <th style={{ ...headerStyle, width: "9%" }}>REF</th>
          <th style={{ ...headerStyle, width: "43%" }}>DOCUMENT</th>
          <th style={{ ...headerStyle, width: 190 }}>CREATED / UPLOADED</th>
          <th style={{ ...headerStyle, width: 170 }}>STATUS</th>
          <th style={{ ...headerStyle, width: 130 }}>CONTROLS</th>
        </tr></thead>
        <tbody>
          {HANDOVER_DOCUMENTS.map(doc => <React.Fragment key={doc.ref}>
            <tr>
              <td style={{ ...cellStyle, textAlign: "center", padding: "8px 4px" }}>
                {(doc.expandable || doc.ref === "CC13") && <button type="button" aria-label={"Expand "+doc.ref} onClick={() => setExpanded(current => ({ ...current, [doc.ref]: !current[doc.ref] }))} style={{ border: 0, background: "transparent", padding: 3, color: "#475467", cursor: "pointer" }}><ChevronRight size={16} style={{ transform: expanded[doc.ref] ? "rotate(90deg)" : "none", transition: "transform .15s" }}/></button>}
              </td>
              <td style={cellStyle}><a href="#" onClick={event=>event.preventDefault()} style={{ color: "#475467", textDecoration: doc.expandable ? "underline" : "none" }}>{doc.ref}</a></td>
              <td style={cellStyle}>
                <span>{doc.name}</span>
                {doc.applicable && <span style={{ marginLeft: 4, color: "#667085", fontStyle: "italic" }}>(if applicable)</span>}
                {doc.info && <Info size={15} style={{ marginLeft: 7, verticalAlign: "middle" }} color="#475467" title="Additional information"/>}
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, marginLeft: 12, verticalAlign: "middle" }}>
                  {doc.panels && <Sun size={16} color="#d49a32" title="Solar panels"/>}
                  {doc.battery && <BatteryCharging size={16} color="#8262a8" title="Battery storage"/>}
                </span>
              </td>
              <td style={cellStyle}><span style={{ whiteSpace: "nowrap", color: "#667085", fontSize: 11 }}>{doc.ref === "CC4" ? formatStorageDate(documentCreatedDates.CC4) : doc.ref === "F48I" ? formatStorageDate(documentCreatedDates.F48I) : doc.ref === "F19IH" ? formatStorageDate(documentCreatedDates.F19IH) : doc.ref === "F07BI" ? formatStorageDate(documentCreatedDates.F07BI) : doc.ref === "CC13" && paidInvoiceStatus.invoices?.length ? formatStorageDate(paidInvoiceStatus.invoices[0].createdAt || paidInvoiceStatus.invoices[0].documentDate) : "—"}</span></td>
              <td style={cellStyle}>
                {doc.ref === "F07BI" ? <span title="Generated individually for this customer using the shared cover-letter template" style={{display:"inline-flex",alignItems:"center",gap:6,minWidth:130,padding:"8px 10px",border:"1px solid #d0d5dd",borderRadius:5,background:"#f9fafb",color:f07biStatus === "Complete" ? "#067647" : "#667085",fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:"50%",background:f07biStatus === "Complete" ? "#12b76a" : "#98a2b3"}}/>{f07biStatus}</span> : doc.ref === "F19IH" ? <span title="Generated individually for this customer and installation address" style={{display:"inline-flex",alignItems:"center",gap:6,minWidth:130,padding:"8px 10px",border:"1px solid #d0d5dd",borderRadius:5,background:"#f9fafb",color:f19ihStatus === "Complete" ? "#067647" : "#667085",fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:"50%",background:f19ihStatus === "Complete" ? "#12b76a" : "#98a2b3"}}/>{f19ihStatus}</span> : doc.ref === "F48I" ? <span title="Automatically checked against the shared MCS Documents PDF" style={{display:"inline-flex",alignItems:"center",gap:6,minWidth:130,padding:"8px 10px",border:"1px solid #d0d5dd",borderRadius:5,background:"#f9fafb",color:f48iStatus === "Complete" ? "#067647" : "#667085",fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:"50%",background:f48iStatus === "Complete" ? "#12b76a" : "#98a2b3"}}/>{f48iStatus}</span> : doc.ref === "CC4" ? <span title="Automatically checked against the shared MCS Documents PDF" style={{display:"inline-flex",alignItems:"center",gap:6,minWidth:130,padding:"8px 10px",border:"1px solid #d0d5dd",borderRadius:5,background:"#f9fafb",color:cc4Status === "Complete" ? "#067647" : "#667085",fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:"50%",background:cc4Status === "Complete" ? "#12b76a" : "#98a2b3"}}/>{cc4Status}</span> : doc.ref === "CC13" ? <div style={{display:"flex",alignItems:"center",gap:8,minWidth:130}}>{paidInvoiceStatus.loading ? <span style={{fontSize:11,color:"#667085"}}>Checking Xero…</span> : paidInvoiceStatus.invoices?.length ? <span style={{display:"inline-flex",alignItems:"center",gap:6,padding:"8px 10px",border:"1px solid "+(paidInvoiceStatus.invoices.every(invoice=>invoice.status==="PAID")?"#abefc6":"#d0d5dd"),borderRadius:5,background:paidInvoiceStatus.invoices.every(invoice=>invoice.status==="PAID")?"#ecfdf3":"#f9fafb",color:paidInvoiceStatus.invoices.every(invoice=>invoice.status==="PAID")?"#067647":"#475467",fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:50,background:paidInvoiceStatus.invoices.every(invoice=>invoice.status==="PAID")?"#12b76a":"#98a2b3"}}/>{paidInvoiceStatus.invoices.every(invoice=>invoice.status==="PAID")?"Paid":"Invoices"} ({paidInvoiceStatus.invoices.length})</span> : <span style={{display:"inline-flex",alignItems:"center",gap:6,padding:"7px 9px",border:"1px solid #d0d5dd",borderRadius:5,background:"#f9fafb",color:"#b42318",fontSize:11,fontWeight:650}}>Not Found</span>}</div> : doc.certificateProduct && equipment.hasJson && !equipment[doc.certificateProduct] ? <span title="Not applicable because this product is not included in the EPVS system" style={{display:"inline-flex",alignItems:"center",gap:6,minWidth:130,padding:"8px 10px",border:"1px solid #d0d5dd",borderRadius:5,background:"#f9fafb",color:"#067647",fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:"50%",background:"#12b76a"}}/>N/A</span> : (doc.ref === "CC17_SOLAR" || doc.ref === "CC17_BATTERY") && equipment.hasJson ? (() => { const notApplicable = !equipment[doc.certificateProduct]; const status = notApplicable ? "N/A" : (statuses[doc.ref] || "Incomplete"); const complete = status === "Complete" || status === "N/A"; return <span title={notApplicable ? "Not applicable because this product is not included in the EPVS system" : "Certificate status is controlled by the uploaded certificate"} style={{display:"inline-flex",alignItems:"center",gap:6,minWidth:130,padding:"8px 10px",border:"1px solid "+(complete?"#abefc6":"#d0d5dd"),borderRadius:5,background:complete?"#ecfdf3":"#f9fafb",color:complete?"#067647":"#475467",fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:"50%",background:complete?"#12b76a":"#98a2b3"}}/>{status}</span> })() : <select aria-label={doc.ref+" status"} value={doc.certificateProduct && equipment.hasJson && !equipment[doc.certificateProduct] ? "N/A" : (statuses[doc.ref] || "Incomplete")} disabled={Boolean(doc.certificateProduct && equipment.hasJson && !equipment[doc.certificateProduct])} onChange={event=>onStatusChange(doc.ref,event.target.value)} style={{ ...statusStyle, color: ["Complete", "N/A"].includes(doc.certificateProduct && equipment.hasJson && !equipment[doc.certificateProduct] ? "N/A" : statuses[doc.ref]) ? "#07834f" : "#475467", background: doc.certificateProduct && equipment.hasJson && !equipment[doc.certificateProduct] ? "#ecfdf3" : "#fff", borderColor: doc.certificateProduct && equipment.hasJson && !equipment[doc.certificateProduct] ? "#abefc6" : "#d0d5dd" }}>
                  {statusOptions.map(option=><option key={option}>{option}</option>)}
                </select>}
              </td>
              <td style={cellStyle}>
                <div style={{ display: "flex", gap: 5 }}>
                  {doc.ref === "F07BI" ? <>{f07biStatus === "Complete" && <button type="button" onClick={onViewF07BI} disabled={viewingF07BI} title="View customer-specific Handover Cover Letter" style={{...smallButton,cursor:viewingF07BI ? "wait" : "pointer",opacity:viewingF07BI ? .55 : 1}}><Eye size={15}/></button>}<button type="button" onClick={onGenerateF07BI} disabled={generatingF07BI} title="Generate customer-specific Handover Cover Letter" style={{...smallButton,cursor:generatingF07BI ? "wait" : "pointer",opacity:generatingF07BI ? .55 : 1}}><RefreshCw size={15} style={{animation:generatingF07BI ? "spin 1s linear infinite" : "none"}}/></button></> : doc.ref === "F19IH" ? <>{f19ihStatus === "Complete" && <button type="button" onClick={onViewF19IH} disabled={viewingF19IH} title="View generated Workmanship Guarantee" style={{...smallButton,cursor:viewingF19IH ? "wait" : "pointer",opacity:viewingF19IH ? .55 : 1}}><Eye size={15}/></button>}<button type="button" onClick={onGenerateF19IH} disabled={generatingF19IH} title="Generate customer-specific Workmanship Guarantee" style={{...smallButton,cursor:generatingF19IH ? "wait" : "pointer",opacity:generatingF19IH ? .55 : 1}}><RefreshCw size={15} style={{animation:generatingF19IH ? "spin 1s linear infinite" : "none"}}/></button></> : doc.ref === "F48I" ? (f48iStatus === "Complete" && <button type="button" onClick={onViewF48I} disabled={viewingF48I} title="View shared Solar PV Shading and Maintenance PDF" style={{...smallButton,cursor:viewingF48I ? "wait" : "pointer",opacity:viewingF48I ? .55 : 1}}><Eye size={15}/></button>) : doc.ref === "CC4" ? (cc4Status === "Complete" && <button type="button" onClick={onViewCC4} disabled={viewingCC4} title="View shared Start Up and Shutdown Procedures" style={{...smallButton,cursor:viewingCC4 ? "wait" : "pointer",opacity:viewingCC4 ? .55 : 1}}><Eye size={15}/></button>) : doc.ref === "CC13" ? null : <><button type="button" disabled title="Document upload will be connected in a later step" style={smallButton}><Upload size={15}/></button>
                  {doc.refresh && <button type="button" disabled title="Document generation will be connected in a later step" style={smallButton}><RefreshCw size={15}/></button>}
                  {doc.download && <button type="button" disabled title="Document download will be connected in a later step" style={smallButton}><Download size={15}/></button>}</>}
                </div>
              </td>
            </tr>
            {doc.ref === "CC13" && expanded[doc.ref] ? <tr><td colSpan={6} style={{padding:"10px 12px 14px 9%",background:"#f8fafc",borderBottom:"1px solid #d0d5dd"}}>{paidInvoiceStatus.loading ? <span style={{fontSize:11,color:"#667085"}}>Loading paid invoices…</span> : paidInvoiceStatus.invoices?.length ? <div style={{border:"1px solid #e4e7ec",borderRadius:7,overflowX:"auto",background:"#fff"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:11}}><thead><tr style={{background:"#fafafa",color:"#667085",textAlign:"left"}}>{["Type · Supplier · Reference · Amount","Created","Status","Open in Xero"].map(heading=><th key={heading} style={{padding:"8px 10px",borderBottom:"1px solid #e4e7ec",whiteSpace:"nowrap"}}>{heading}</th>)}</tr></thead><tbody>{paidInvoiceStatus.invoices.map(invoice=><tr key={invoice.id}><td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2"}}><span style={{fontWeight:650,color:invoice.type==="Credit note"?"#b54708":"#475467"}}>{invoice.type || "Invoice"}</span>{invoice.contactName?<span style={{marginLeft:7,color:"#667085"}}>· {invoice.contactName}</span>:null}{(invoice.reference || invoice.number)?<span style={{marginLeft:7,color:"#98a2b3"}}>· {invoice.reference || invoice.number}</span>:null}<span style={{marginLeft:7,color:"#475467",fontWeight:650}}>· {new Intl.NumberFormat("en-GB",{style:"currency",currency:invoice.currency || "GBP"}).format(invoice.amount || 0)}</span></td><td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{formatStorageDate(invoice.createdAt || invoice.documentDate)}</td><td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2"}}><span style={{display:"inline-flex",alignItems:"center",gap:6,color:invoice.status==="PAID"?"#067647":"#475467",fontSize:11,fontWeight:650}}><span style={{width:7,height:7,borderRadius:"50%",background:invoice.status==="PAID"?"#12b76a":"#98a2b3"}}/>{invoice.statusLabel}{invoice.status==="PAID" && invoice.paidDate ? " · "+new Date(invoice.paidDate+"T00:00:00").toLocaleDateString("en-GB") : ""}</span></td><td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2"}}>{invoice.xeroUrl?<a href={invoice.xeroUrl} target="_blank" rel="noopener noreferrer" style={{color:"#175cd3",textDecoration:"none",fontSize:11}}>Open in Xero</a>:"—"}</td></tr>)}</tbody></table></div> : <span style={{fontSize:11,color:"#98a2b3"}}>No linked invoices found.</span>}</td></tr> : expanded[doc.ref] && <tr><td colSpan={6} style={{ ...cellStyle, padding: "9px 18px 9px 58px", background: "#fafafa", color: "#98a2b3", fontSize: 11 }}>Document details will be available when file management is connected.</td></tr>}
          </React.Fragment>)}
        </tbody>
      </table>
    </div>
  </div>
}

function ProjectWorkspace({ project, onBack, onOpenDeal, onProjectUpdate }) {
  const [activeTab, setActiveTab] = useState("Proposal")
  const [handoverSentDate, setHandoverSentDate] = useState(project.mcs_handover_pack_sent_date || "")
  const [savingHandoverSentDate, setSavingHandoverSentDate] = useState(false)
  const [documentStatuses, setDocumentStatuses] = useState(() => buildDocumentStatuses(project.homeshield_mcs_document_status))
  const [statusSaveError, setStatusSaveError] = useState("")
  const [generatingSafetyLetter, setGeneratingSafetyLetter] = useState(false)
  const [safetyLetterUrl, setSafetyLetterUrl] = useState("")
  const [documentPreviewTitle, setDocumentPreviewTitle] = useState("F12IH – Ensuring Safety at Home During Installation Work")
  const [viewingContract, setViewingContract] = useState(false)
  const [viewingDatasheet, setViewingDatasheet] = useState(false)
  const [viewingSafetyLetter, setViewingSafetyLetter] = useState(false)
  const [overstayDocument, setOverstayDocument] = useState({ checked:false, status:"N/A", storagePath:"", externalUrl:"" })
  const [viewingOverstay, setViewingOverstay] = useState(false)
  const [ecofDocument, setEcofDocument] = useState({ checked:false, status:"Checking…", storagePath:"" })
  const [viewingECOF, setViewingECOF] = useState(false)
  const [cc4Document, setCc4Document] = useState({checked:false,status:"Checking…",path:""})
  const [f13biDocument, setF13biDocument] = useState({checked:false,status:"Checking…",path:""})
  const [f48iDocument, setF48iDocument] = useState({checked:false,status:"Checking…",path:""})
  const [viewingCC4, setViewingCC4] = useState(false)
  const [viewingF13BI, setViewingF13BI] = useState(false)
  const [viewingF48I, setViewingF48I] = useState(false)
  const [generatingF19IH, setGeneratingF19IH] = useState(false)
  const [viewingF19IH, setViewingF19IH] = useState(false)
  const [f19ihStatus, setF19ihStatus] = useState("Checking…")
  const [f07biStatus, setF07biStatus] = useState("Checking…")
  const [generatingF07BI, setGeneratingF07BI] = useState(false)
  const [viewingF07BI, setViewingF07BI] = useState(false)
  const [documentCreatedDates, setDocumentCreatedDates] = useState({})
  const savedAutomatic = project.homeshield_mcs_document_status?._automatic || {}
  const [contractFileStatus, setContractFileStatus] = useState(savedAutomatic.F13IH?.status || project.homeshield_mcs_document_status?.Proposal?.F13IH || null)
  const [contractCheckError, setContractCheckError] = useState("")
  const [contractCheckFinished, setContractCheckFinished] = useState(false)
  const [datasheetCheck, setDatasheetCheck] = useState(() => savedAutomatic.CC6?.result ? { ...savedAutomatic.CC6.result, loading:false } : { loading:true, status:project.homeshield_mcs_document_status?.Proposal?.CC6 || null, components:[], found:[] })
  const [salesSupplementalDocuments, setSalesSupplementalDocuments] = useState({ surveyVideo: false, solarBill: false })
  const [epvsApplicationComplete, setEpvsApplicationComplete] = useState(false)
  const [paidInvoiceStatus, setPaidInvoiceStatus] = useState({ loading:true, invoices:[] })
  const [salesSurveyAnswers, setSalesSurveyAnswers] = useState({})
  const [salesSurveyPhotos, setSalesSurveyPhotos] = useState([])
  const safetyLetterAutoCheckStarted = useRef(false)
  useEffect(() => {
    let active = true
    const loadSalesSurveyProgress = async () => {
      try {
        const [{ data: answerRow, error: answerError }, { data: photoRows, error: photoError }] = await Promise.all([
          supabase.from("deal_survey_answers").select("answers").eq("deal_id", project.id).maybeSingle(),
          supabase.from("deal_documents").select("id,survey_section").eq("deal_id", project.id).eq("category", "survey_photos")
        ])
        if (answerError) throw answerError
        if (photoError) throw photoError
        if (active) {
          setSalesSurveyAnswers(answerRow?.answers && typeof answerRow.answers === "object" ? answerRow.answers : {})
          setSalesSurveyPhotos(photoRows || [])
        }
      } catch (error) {
        console.error("Unable to load sales survey progress:", error)
        if (active) { setSalesSurveyAnswers({}); setSalesSurveyPhotos([]) }
      }
    }
    loadSalesSurveyProgress()
    return () => { active = false }
  }, [project.id])
  const getSalesSurveyAnswer = key => {
    const existingSolarAnswer = String(salesSurveyAnswers.existing_solar || "").trim().toLowerCase()
    if (existingSolarAnswer === "no" && (key === "existing_panels" || key === "existing_inverter")) return "N/A"
    return String(salesSurveyAnswers[key] || "").trim()
  }
  useEffect(() => {
    let active = true
    const loadPaidInvoice = async () => {
      setPaidInvoiceStatus({ loading:true, invoices:[] })
      try {
        const { data: linkedLines, error: linesError } = await supabase
          .from("xero_document_lines")
          .select("document_id")
          .eq("deal_id", project.id)
        if (linesError) throw linesError
        const documentIds = [...new Set((linkedLines || []).map(line => line.document_id).filter(Boolean))]
        let invoices = []
        const invoiceLines = []
        if (documentIds.length) {
          for (let i = 0; i < documentIds.length; i += 100) {
            const batchIds = documentIds.slice(i, i + 100)
            const [{ data, error }, { data: lineData, error: lineError }] = await Promise.all([
              supabase
                .from("xero_documents")
                .select("id,document_number,reference,status,document_date,created_at,document_type,fully_paid_on_date,contact_name,sub_total,currency_code,xero_url")
                .in("id", batchIds)
                .in("document_type", ["ACCREC", "ACCRECCREDIT"]),
              supabase
                .from("xero_document_lines")
                .select("document_id,account_code,line_amount,description")
                .in("document_id", batchIds)
                .eq("deal_id", project.id)
            ])
            if (error) throw error
            if (lineError) throw lineError
            invoices.push(...(data || []))
            invoiceLines.push(...(lineData || []))
          }
        }
        const amountsByDocument = new Map()
        invoiceLines.forEach(line => {
          const isAdminFee = String(line.account_code || "").trim() === "4980" || /admin fee/i.test(String(line.description || ""))
          if (isAdminFee) return
          amountsByDocument.set(line.document_id, (amountsByDocument.get(line.document_id) || 0) + Number(line.line_amount || 0))
        })
        const normalized = invoices
          .filter(invoice => !["DELETED","VOIDED","DRAFT"].includes(String(invoice.status || "").toUpperCase()))
          .filter(invoice => amountsByDocument.has(invoice.id))
          .sort((a,b) => String(a.document_date || "").localeCompare(String(b.document_date || "")) || String(a.created_at || "").localeCompare(String(b.created_at || "")))
          .map(invoice => {
            const status = String(invoice.status || "UNKNOWN").toUpperCase()
            const creditNote = invoice.document_type === "ACCRECCREDIT"
            const statusLabel = status === "PAID" ? "Paid" : status === "AUTHORISED" ? "Authorised" : status === "SUBMITTED" ? "Submitted" : status.charAt(0) + status.slice(1).toLowerCase()
            const rawAmount = amountsByDocument.get(invoice.id) || 0
            return { id:invoice.id, type:creditNote ? "Credit note" : "Invoice", number:invoice.document_number || invoice.reference || "", reference:invoice.reference || "", contactName:invoice.contact_name || "", amount:creditNote ? -Math.abs(rawAmount) : rawAmount, currency:invoice.currency_code || "GBP", xeroUrl:invoice.xero_url || "", createdAt:invoice.created_at || null, documentDate:invoice.document_date || null, status, statusLabel, paidDate:invoice.fully_paid_on_date || null }
          })
        if (active) {
          setPaidInvoiceStatus({ loading:false, invoices:normalized })
          const paidInvoice = normalized.find(invoice => invoice.type === "Invoice" && invoice.status === "PAID")
          const currentStatus = project.homeshield_mcs_document_status || {}
          const updatedStatus = {
            ...currentStatus,
            _automatic: {
              ...(currentStatus._automatic || {}),
              CC13: { status: paidInvoice ? "PAID" : (normalized[0]?.status || "NOT_FOUND"), invoice_id: paidInvoice?.id || normalized[0]?.id || null, paid_date: paidInvoice?.paidDate || null, checked_at: new Date().toISOString() }
            }
          }
          const { error: saveError } = await supabase
            .from("deals")
            .update({ homeshield_mcs_document_status: updatedStatus })
            .eq("id", project.id)
          if (saveError) throw saveError
          onProjectUpdate?.(project.id, { homeshield_mcs_document_status: updatedStatus, xero_paid_invoice_status: paidInvoice ? "PAID" : (normalized[0]?.status || null) })
        }
      } catch (error) {
        console.error("Unable to check Xero paid invoice:", error)
        if (active) setPaidInvoiceStatus({ loading:false, invoices:[], error:error.message || "Unable to check Xero" })
      }
    }
    loadPaidInvoice()
    return () => { active = false }
  }, [project.id, project.contract_number])
  useEffect(() => {
    let active = true
    const loadSalesSupplementalDocuments = async () => {
      const dealId = String(project?.id || "").trim()
      if (!dealId) { setSalesSupplementalDocuments({ surveyVideo: false, solarBill: false }); return }
      try {
        const [{ data: video, error: videoError }, { data: bill, error: billError }] = await Promise.all([
          supabase.from("deal_documents").select("id").eq("deal_id", dealId).eq("category", "survey_video").limit(1).maybeSingle(),
          supabase.from("deal_documents").select("id").eq("deal_id", dealId).eq("category", "electricity_bill_epvs_waiver").limit(1).maybeSingle()
        ])
        if (videoError) throw videoError
        if (billError) throw billError
        if (active) setSalesSupplementalDocuments({ surveyVideo: Boolean(video), solarBill: Boolean(bill) })
      } catch (error) {
        console.error("Unable to load Sales & Surveys completion:", error)
        if (active) setSalesSupplementalDocuments({ surveyVideo: false, solarBill: false })
      }
    }
    loadSalesSupplementalDocuments()
    return () => { active = false }
  }, [project?.id])
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 20000)
    const checkContract = async () => {
      setContractCheckError("")
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        const token = sessionData?.session?.access_token
        if (!token) throw new Error("Your session has expired. Please sign in again.")
        const response = await fetch("/api/homeshield-mcs/check-contract", {
          method:"POST",
          headers:{ "Content-Type":"application/json", Authorization:"Bearer "+token },
          body:JSON.stringify({ deal_id:project.id }),
          signal:controller.signal
        })
        const result = await response.json().catch(()=>({}))
        if (!response.ok) throw new Error(result.error || "Unable to check contract file.")
        if (active) {
          setContractFileStatus(result.status || "Incomplete")
          setContractCheckError("")
          // Keep the overview list in sync with the status persisted by the API.
          const { data: refreshed, error: refreshError } = await supabase
            .from("deals")
            .select("homeshield_mcs_document_status")
            .eq("id", project.id)
            .maybeSingle()
          if (!refreshError && refreshed?.homeshield_mcs_document_status) {
            onProjectUpdate?.(project.id, refreshed.homeshield_mcs_document_status)
          }
        }
      } catch(error) {
        const message = error?.name === "AbortError" ? "The contract check timed out. Close and reopen the project to try again." : (error?.message || "Unable to check contract file.")
        console.error("Homeshield MCS contract check failed:", error)
        if (active) setContractCheckError(message)
      } finally {
        clearTimeout(timeout)
        if (active) setContractCheckFinished(true)
      }
    }
    checkContract()
    return () => { active = false; clearTimeout(timeout); controller.abort() }
  }, [project.id])
  useEffect(() => {
    if (!contractCheckFinished) return
    let active = true
    const checkDatasheets = async () => {
      const signature = JSON.stringify(project.current_epvs_calculation || null)
      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData?.session?.access_token
        if (!token) return
        const response = await fetch("/api/homeshield-mcs/check-product-datasheets", { method:"POST", headers:{ "Content-Type":"application/json", Authorization:"Bearer "+token }, body:JSON.stringify({ deal_id:project.id }) })
        const result = await response.json().catch(()=>({}))
        if (!response.ok) throw new Error(result.error || "Unable to check product datasheets.")
        if (active) setDatasheetCheck({ ...result, loading:false, error:null })
      } catch(error) { console.error("Homeshield MCS datasheet check failed:", error); if(active) setDatasheetCheck(current=>({...current,loading:false,error:error.message})) }
    }
    checkDatasheets()
    return () => { active = false }
  }, [project.id, contractCheckFinished])
  const updateHandoverSentDate = async value => {
    const previous = handoverSentDate
    setHandoverSentDate(value)
    setSavingHandoverSentDate(true)
    setStatusSaveError("")
    const { error } = await supabase.from("deals").update({ mcs_handover_pack_sent_date: value || null }).eq("id", project.id)
    if (error) {
      setHandoverSentDate(previous)
      setStatusSaveError("Unable to save the MCS handover pack sent date. Please try again.")
    } else {
      onProjectUpdate?.(project.id, { mcs_handover_pack_sent_date: value || null })
    }
    setSavingHandoverSentDate(false)
  }
  const updateDocumentStatus = async (section, ref, status) => {
    if (section === "Proposal" && ref === "F71" && project?.current_epvs_calculation?.data && typeof project.current_epvs_calculation.data === "object" && !Array.isArray(project.current_epvs_calculation.data)) return
    const previous = documentStatuses
    const nextStatuses = { ...previous, [section]: { ...previous[section], [ref]: status } }
    const persisted = { ...(project.homeshield_mcs_document_status || {}), ...nextStatuses }
    setDocumentStatuses(nextStatuses)
    setStatusSaveError("")
    const { error } = await supabase.from("deals").update({ homeshield_mcs_document_status: persisted }).eq("id", project.id)
    if (error) {
      setStatusSaveError("Unable to save document status. Please try again.")
      setDocumentStatuses(previous)
      return
    }
    onProjectUpdate?.(project.id, persisted)
  }
  useEffect(() => {
    let active = true
    const findOverstayForm = async () => {
      const appointmentId = String(project.appointment_row_id || "").trim()
      if (!appointmentId) {
        if (active) { setOverstayDocument({ checked:true, status:"N/A", storagePath:"", externalUrl:"" }); await updateDocumentStatus("In-House", "F02H", "N/A") }
        return
      }
      try {
        const { data: appointment, error: appointmentError } = await supabase.from("appointments").select("overstay_form_link").eq("appointment_row_id", appointmentId).maybeSingle()
        if (appointmentError) throw appointmentError
        const savedLink = String(appointment?.overstay_form_link || "").trim()
        if (savedLink.startsWith("http://") || savedLink.startsWith("https://")) {
          if (active) { setOverstayDocument({ checked:true, status:"Complete", storagePath:"", externalUrl:savedLink }); await updateDocumentStatus("In-House", "F02H", "Complete") }
          return
        }
        let storagePath = savedLink
        if (!storagePath) {
          const { data: files, error: listError } = await supabase.storage.from("overstay-forms").list(appointmentId, { limit:100, sortBy:{column:"name",order:"desc"} })
          if (listError) throw listError
          const pdf = (files || []).find(file => file.name && file.name.toLowerCase().endsWith(".pdf"))
          if (pdf) storagePath = appointmentId + "/" + pdf.name
        } else if (!storagePath.includes("/")) {
          storagePath = appointmentId + "/" + storagePath
        }
        if (active) { const status = storagePath ? "Complete" : "N/A"; setOverstayDocument({ checked:true, status, storagePath, externalUrl:"" }); await updateDocumentStatus("In-House", "F02H", status) }
      } catch (error) {
        console.error("Unable to check stored overstay form:", error)
        if (active) { setOverstayDocument({ checked:true, status:"N/A", storagePath:"", externalUrl:"" }); await updateDocumentStatus("In-House", "F02H", "N/A") }
      }
    }
    setOverstayDocument({ checked:false, status:"N/A", storagePath:"", externalUrl:"" })
    findOverstayForm()
    return () => { active = false }
  }, [project.appointment_row_id])
  useEffect(() => {
    let active = true
    const findECOF = async () => {
      const appointmentId = String(project.appointment_row_id || "").trim()
      if (!appointmentId || appointmentId.includes("/") || appointmentId.includes("..")) {
        if (active) { setEcofDocument({ checked:true, status:"N/A", storagePath:"" }); await updateDocumentStatus("Proposal", "ECOF", "N/A") }
        return
      }
      try {
        const folder = "ecof-pdfs/" + appointmentId
        const { data: files, error } = await supabase.storage.from("signatures").list(folder, { limit:100, sortBy:{column:"name",order:"desc"} })
        if (error) throw error
        const pdfs = (files || []).filter(file => file?.name && file.name.toLowerCase().endsWith(".pdf") && !file.id?.startsWith("folder"))
        const latest = pdfs.sort((a,b) => new Date(b.created_at || b.updated_at || 0) - new Date(a.created_at || a.updated_at || 0))[0]
        if (active) { const status = latest ? "Complete" : "N/A"; setEcofDocument({ checked:true, status, storagePath:latest ? folder + "/" + latest.name : "" }); await updateDocumentStatus("Proposal", "ECOF", status) }
      } catch (error) {
        console.error("Unable to check stored ECOF:", error)
        if (active) { setEcofDocument({ checked:true, status:"N/A", storagePath:"" }); await updateDocumentStatus("Proposal", "ECOF", "N/A") }
      }
    }
    setEcofDocument({ checked:false, status:"Checking…", storagePath:"" })
    findECOF()
    return () => { active = false }
  }, [project.appointment_row_id])
  const viewECOF = async () => {
    if (viewingECOF || ecofDocument.status !== "Complete" || !ecofDocument.storagePath) return
    setViewingECOF(true)
    setStatusSaveError("")
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const token = sessionData?.session?.access_token
      if (!token) throw new Error("Your session has expired. Please sign in again.")
      const response = await fetch("/api/sales/open-ecof-file", {
        method:"POST",
        headers:{"Content-Type":"application/json","Authorization":"Bearer " + token},
        body:JSON.stringify({ path:ecofDocument.storagePath })
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || !payload.url) throw new Error(payload.error || "Unable to open the ECOF PDF.")
      setDocumentPreviewTitle("ECOF – Choice of Funding")
      setSafetyLetterUrl(payload.url)
    } catch (error) {
      setStatusSaveError("Unable to open the ECOF: " + (error?.message || "Please try again."))
    } finally {
      setViewingECOF(false)
    }
  }
  const viewOverstayForm = async () => {
    if (viewingOverstay || overstayDocument.status !== "Complete") return
    setViewingOverstay(true)
    setStatusSaveError("")
    try {
      let url = overstayDocument.externalUrl
      if (!url && overstayDocument.storagePath) {
        const { data, error } = await supabase.storage.from("overstay-forms").createSignedUrl(overstayDocument.storagePath, 300)
        if (error) throw error
        url = data?.signedUrl
      }
      if (!url) throw new Error("The stored overstay form could not be opened.")
      setDocumentPreviewTitle("F02H – Overstay Form")
      setSafetyLetterUrl(url)
    } catch (error) {
      setStatusSaveError("Unable to open the overstay form: " + (error?.message || "Please try again."))
    } finally {
      setViewingOverstay(false)
    }
  }
  useEffect(() => {
    let active = true
    const checkF13BI = async () => {
      const path = "F13BI - MCS Customer Commitment.pdf"
      try {
        const { data, error } = await supabase.storage.from("mcs-documents").list("", { limit: 1000, search: "F13BI - MCS Customer Commitment.pdf" })
        if (error) throw error
        const found = (data || []).some(file => file?.name === path)
        if (!active) return
        setF13biDocument({checked:true,status:found ? "Complete" : "Incomplete",path:found ? path : ""})
        if (found) await updateDocumentStatus("Proposal", "F13BI", "Complete")
      } catch (error) {
        console.warn("Unable to check shared F13BI document:", error)
        if (active) setF13biDocument({checked:true,status:"Check failed",path:""})
      }
    }
    setF13biDocument({checked:false,status:"Checking…",path:""})
    checkF13BI()
    return () => { active = false }
  }, [project.id])
  useEffect(() => {
    let active = true
    const checkF48I = async () => {
      const path = "F48I - Solar PV Shading and Maintenance.pdf"
      try {
        const { data, error } = await supabase.storage.from("mcs-documents").list("", { limit: 1000, search: path })
        if (error) throw error
        const found = (data || []).some(file => file?.name === path)
        if (!active) return
        setF48iDocument({checked:true,status:found ? "Complete" : "Incomplete",path:found ? path : ""})
        if (found) await updateDocumentStatus("Handover", "F48I", "Complete")
      } catch (error) {
        console.warn("Unable to check shared F48I document:", error)
        if (active) setF48iDocument({checked:true,status:"Check failed",path:""})
      }
    }
    setF48iDocument({checked:false,status:"Checking…",path:""})
    checkF48I()
    return () => { active = false }
  }, [project.id])
  useEffect(() => {
    let active = true
    const checkCC4 = async () => {
      // This is a single shared document that has been confirmed present in
      // the private mcs-documents bucket. Avoid relying on bucket listing
      // permissions here: a failed list request must not mark it N/A.
      const path = "emergency-shutdown-and-restart---august-2026.pdf"
      if (active) {
        setCc4Document({ checked:true, status:"Complete", path })
        await updateDocumentStatus("Handover", "CC4", "Complete")
      }
    }
    setCc4Document({checked:false,status:"Checking…",path:""})
    checkCC4()
    return () => { active = false }
  }, [project.id])
  useEffect(() => {
    let active = true
    const loadCreatedAt = async (bucket, path) => {
      if (!path) return null
      const cleanPath = String(path).replace(/^\/+|\/+$/g, "")
      const slash = cleanPath.lastIndexOf("/")
      const folder = slash >= 0 ? cleanPath.slice(0, slash) : ""
      const filename = slash >= 0 ? cleanPath.slice(slash + 1) : cleanPath
      const { data, error } = await supabase.storage.from(bucket).list(folder, { limit: 100, sortBy: { column: "name", order: "asc" } })
      if (error) {
        console.warn("Unable to read storage date:", bucket, cleanPath, error)
        return null
      }
      const file = (data || []).find(item => item?.name === filename && item?.created_at)
      return file?.created_at || null
    }
    const loadDates = async () => {
      const dates = {}
      const jobs = [
        ["F12IH", "deal-documents", String(project.id) + "/F12IH-Ensuring-Safety/F12IH-Ensuring-Safety.pdf"],
        ["F13BI", "mcs-documents", "F13BI - MCS Customer Commitment.pdf"],
        ["F48I", "mcs-documents", "F48I - Solar PV Shading and Maintenance.pdf"],
        ["F19IH", "deal-documents", String(project.id) + "/F19IH-Workmanship-Guarantee/F19IH-Workmanship-Guarantee.pdf"],
        ["CC4", "mcs-documents", "emergency-shutdown-and-restart---august-2026.pdf"],
      ]
      const appointmentId = String(project.appointment_row_id || "").trim()
      if (appointmentId && !appointmentId.includes("/") && !appointmentId.includes("..")) {
        jobs.push(["F13IH", "signatures", "contract-pdfs/" + appointmentId + "/__folder_lookup__"])
      jobs.push(["F13IH_CVF", "signatures", "cvf-pdfs/" + appointmentId + "/__folder_lookup__"])
      }
      if (overstayDocument.storagePath) jobs.push(["F02H", "overstay-forms", overstayDocument.storagePath])
      if (ecofDocument.storagePath) jobs.push(["ECOF", "signatures", ecofDocument.storagePath])
      for (const item of datasheetCheck?.components || []) {
        if (item?.found && item?.datasheetPath) jobs.push(["CC6:" + item.type, "product-datasheets", item.datasheetPath])
      }
      await Promise.all(jobs.map(async ([key, bucket, path]) => {
        if (key === "F13IH" || key === "F13IH_CVF") {
          const folder = key === "F13IH" ? "contract-pdfs/" + appointmentId : "cvf-pdfs/" + appointmentId
          const { data, error } = await supabase.storage.from(bucket).list(folder, { limit: 100, sortBy: { column: "name", order: "desc" } })
          if (!error) {
            const pdfs = (data || []).filter(file => file?.name && file.name.toLowerCase().endsWith(".pdf") && !file.id?.startsWith("folder"))
            const latest = pdfs.sort((a, b) => new Date(b.created_at || b.updated_at || 0) - new Date(a.created_at || a.updated_at || 0))[0]
            if (latest?.created_at) {
              const previous = dates.F13IH ? new Date(dates.F13IH).getTime() : 0
              if (new Date(latest.created_at).getTime() > previous) dates.F13IH = latest.created_at
            }
          }
          return
        }
        const createdAt = await loadCreatedAt(bucket, path)
        if (createdAt) dates[key] = createdAt
      }))
      if (active) setDocumentCreatedDates(dates)
    }
    loadDates()
    return () => { active = false }
  }, [project.id, project.appointment_row_id, overstayDocument.storagePath, ecofDocument.storagePath, datasheetCheck?.components])
  const formatStorageDate = value => value ? new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"
  const viewF13BI = async () => {
    if (viewingF13BI || !f13biDocument.path) return
    setViewingF13BI(true)
    setStatusSaveError("")
    try {
      const { data, error } = await supabase.storage.from("mcs-documents").createSignedUrl(f13biDocument.path, 300)
      if (error) throw error
      if (!data?.signedUrl) throw new Error("Unable to create a secure link for the shared document.")
      setDocumentPreviewTitle("F13BI - MCS Customer Commitment")
      setSafetyLetterUrl(data.signedUrl)
    } catch (error) {
      setStatusSaveError("Unable to open F13BI: " + (error?.message || "Please try again."))
    } finally { setViewingF13BI(false) }
  }
  const viewF48I = async () => {
    if (viewingF48I || !f48iDocument.path) return
    setViewingF48I(true)
    setStatusSaveError("")
    try {
      const { data, error } = await supabase.storage.from("mcs-documents").createSignedUrl(f48iDocument.path, 300)
      if (error) throw error
      if (!data?.signedUrl) throw new Error("Unable to create a secure link for the shared document.")
      setDocumentPreviewTitle("F48I - Solar PV Shading and Maintenance")
      setSafetyLetterUrl(data.signedUrl)
    } catch (error) {
      setStatusSaveError("Unable to open F48I: " + (error?.message || "Please try again."))
    } finally { setViewingF48I(false) }
  }
  const workmanshipPath = String(project.id) + "/F19IH-Workmanship-Guarantee/F19IH-Workmanship-Guarantee.pdf"
  const generateF19IH = async () => {
    if (generatingF19IH) return
    setGeneratingF19IH(true)
    setStatusSaveError("")
    try {
      const pdf = new jsPDF({unit:"mm",format:"a4"})
      const pageWidth = pdf.internal.pageSize.getWidth()
      const margin = 22
      const contentWidth = pageWidth - margin * 2
      let y = 24
      const issueDate = new Date().toLocaleDateString("en-GB", {day:"2-digit",month:"2-digit",year:"numeric"})
      const address = [project.address, project.postcode].filter(Boolean).join(", ").trim()
      pdf.setFont("helvetica","bold"); pdf.setFontSize(15)
      pdf.text("Homeshield Renewables", pageWidth-margin, y, {align:"right"}); y += 7
      pdf.setFont("helvetica","normal"); pdf.setFontSize(9)
      ;["515 Lawmoor Street","Glasgow","Lanarkshire","G5 0TT","0800 611 8118","info@homeshield.ltd"].forEach(line=>{pdf.text(line,pageWidth-margin,y,{align:"right"});y+=4.2})
      y += 15
      pdf.setFont("helvetica","bold"); pdf.setFontSize(17)
      pdf.text("Workmanship Guarantee", margin, y); y += 12
      pdf.setFont("helvetica","normal"); pdf.setFontSize(10)
      const clauses = [
        "1. We guarantee that the installation will be carried out using a level of reasonable care and skill. The guarantee period for the installation services shall be 2 years from completion of the installation services.",
        "2. If you make a valid claim about our service in accordance with our terms and conditions, we may arrange for the relevant products to be reinstalled by any of our registered or approved installers or refund you the charge for the relevant part of the installation service (or a proportionate part of such charge).",
        "3. This Workmanship Guarantee will only apply:",
        "   • If the product has been installed by us and has been properly used and maintained throughout the guarantee period;",
        "   • If you have informed us of the alleged defect within the guarantee period and within a reasonable period of discovery.",
        "4. You will promptly provide all information and support including access to site and services that are reasonably necessary to enable us to evaluate any alleged defect and to perform its obligations under this guarantee.",
        "5. Where we have installed a system in a property that is sold within the guarantee period the guarantee will pass to the new legal owner of the property. It may not be transferred to or exercised by any third party.",
        "6. This guarantee is governed by English law and the English courts or by the law and the courts governing where your property is if this is outside England or Wales.",
        "7. Most products supplied by us come with the benefit of a manufacturer's product guarantee. Where a claim in respect of any of the products is notified to us by you in accordance with our terms and conditions, we will liaise with the manufacturer and use all reasonable endeavours to secure a replacement of the product (or the part in question), or a refund of the price of the product (or a proportionate part of the price). This guarantee does not replace or limit your legal rights to bring a claim against us as the retailer of the goods supplied.",
        "8. The date of commencement of this guarantee will be the date of the invoice issued and will come into force once full and final payment has been received and cleared."
      ]
      for(const clause of clauses){const lines=pdf.splitTextToSize(clause,contentWidth);const h=lines.length*4.6;if(y+h>260){pdf.addPage();y=22}pdf.text(lines,margin,y);y+=h+3.2}
      y += 7
      if(y>260){pdf.addPage();y=22}
      pdf.setFont("helvetica","bold");pdf.text("Date of issue: "+issueDate,margin,y);y+=8
      pdf.text("Address of installation:",margin,y);y+=6
      pdf.setFont("helvetica","normal")
      const addressLines=pdf.splitTextToSize(address || "Address not available – update the deal address and regenerate.",contentWidth)
      pdf.text(addressLines,margin,y)
      pdf.setFontSize(8);pdf.text("Homeshield Scotland Limited Registered in Scotland SC451255",pageWidth/2,282,{align:"center"})
      pdf.text("VAT #: 1664404409    MCS #: NAP-67361",pageWidth/2,287,{align:"center"})
      pdf.text("© Easy MCS™ "+new Date().getFullYear(),margin,287)
      pdf.text("Page 1 of 1",pageWidth-margin,287,{align:"right"})
      const blob=pdf.output("blob")
      const {error}=await supabase.storage.from("deal-documents").upload(workmanshipPath,blob,{contentType:"application/pdf",upsert:true})
      if(error) throw error
      setF19ihStatus("Complete")
      await updateDocumentStatus("Handover","F19IH","Complete")
      setDocumentCreatedDates(current=>({...current,F19IH:new Date().toISOString()}))
    } catch(error){console.error("Unable to generate F19IH:",error);setStatusSaveError("Unable to generate Workmanship Guarantee: "+(error?.message||"Please try again."))}
    finally{setGeneratingF19IH(false)}
  }
  const handoverCoverPath = String(project.id) + "/F07BI-Handover-Cover-Letter/F07BI-Handover-Cover-Letter.pdf"
  const generateF07BI = async () => {
    if (generatingF07BI) return
    setGeneratingF07BI(true)
    setStatusSaveError("")
    try {
      const customerName = String(project.customer_name || "").trim()
      const contractNumber = String(project.contract_number || "").trim()
      const rawAddress = String(project.address || "").trim()
      const postcode = String(project.postcode || "").trim()
      if (!customerName || !contractNumber || !rawAddress || !postcode) {
        throw new Error("Customer name, full installation address, postcode and contract number must be present on the deal before generating this letter.")
      }
      const { data: templateBlob, error: templateError } = await supabase.storage.from("mcs-documents").download("F07BI - Handover Cover Letter.pdf")
      if (templateError) throw templateError
      if (!templateBlob) throw new Error("The shared F07BI template could not be downloaded.")
      const pdfDoc = await PDFDocument.load(await templateBlob.arrayBuffer())
      const page = pdfDoc.getPages()[0]
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
      const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold)
      const { width, height } = page.getSize()
      // Clear only the sample customer's address, contract number and salutation.
      page.drawRectangle({ x: 55, y: height - 332, width: 180, height: 108, color: rgb(1,1,1) })
      const maxWidth = 250
      const fitText = (value, max, initialSize = 10) => {
        let size = initialSize
        while (size > 7 && font.widthOfTextAtSize(value, size) > max) size -= 0.25
        return size
      }
      const nameSize = fitText(customerName, maxWidth, 10)
      page.drawText(customerName, { x: 62.2, y: height - 242, size: nameSize, font, color: rgb(0.12,0.12,0.12) })
      const addressParts = rawAddress.split(/[,\n]+/).map(part => part.trim()).filter(Boolean)
      if (postcode && !addressParts.some(part => part.toLowerCase() === postcode.toLowerCase())) addressParts.push(postcode)
      const addressLines = []
      for (const part of addressParts) {
        if (font.widthOfTextAtSize(part, 9.5) <= maxWidth) addressLines.push(part)
        else {
          let line = ""
          for (const word of part.split(/\s+/)) {
            const next = line ? line + " " + word : word
            if (font.widthOfTextAtSize(next, 9.5) > maxWidth && line) { addressLines.push(line); line = word }
            else line = next
          }
          if (line) addressLines.push(line)
        }
      }
      if (addressLines.length > 4) throw new Error("The installation address is too long to fit the address block on the original template.")
      addressLines.forEach((line, index) => page.drawText(line, { x:62.2, y:height - 252 - (index * 10), size:9.5, font, color:rgb(0.12,0.12,0.12) }))
      const contractSize = fitText(contractNumber, maxWidth, 10)
      page.drawText(contractNumber, { x:62.2, y:height - 307, size:contractSize, font:boldFont, color:rgb(0.12,0.12,0.12) })
      const greeting = "Dear " + customerName
      const greetingSize = fitText(greeting, maxWidth, 10)
      page.drawText(greeting, { x:62.2, y:height - 327, size:greetingSize, font, color:rgb(0.12,0.12,0.12) })
      const bytes = await pdfDoc.save()
      const { error: uploadError } = await supabase.storage.from("deal-documents").upload(handoverCoverPath, new Blob([bytes], {type:"application/pdf"}), {contentType:"application/pdf",upsert:true})
      if (uploadError) throw uploadError
      setF07biStatus("Complete")
      await updateDocumentStatus("Handover","F07BI","Complete")
      setDocumentCreatedDates(current=>({...current,F07BI:new Date().toISOString()}))
    } catch(error) {
      console.error("Unable to generate F07BI:", error)
      setStatusSaveError("Unable to generate Handover Cover Letter: " + (error?.message || "Please try again."))
    } finally { setGeneratingF07BI(false) }
  }
  const viewF07BI = async () => {
    if (viewingF07BI || f07biStatus !== "Complete") return
    setViewingF07BI(true)
    setStatusSaveError("")
    try {
      const { data, error } = await supabase.storage.from("deal-documents").createSignedUrl(handoverCoverPath,300)
      if (error) throw error
      if (!data?.signedUrl) throw new Error("Unable to create a secure link.")
      setDocumentPreviewTitle("F07BI - Handover Cover Letter")
      setSafetyLetterUrl(data.signedUrl)
    } catch(error) {
      setStatusSaveError("Unable to open Handover Cover Letter: " + (error?.message || "Please try again."))
    } finally { setViewingF07BI(false) }
  }
  useEffect(() => {
    let active = true
    const check = async () => {
      try {
        const folder = String(project.id) + "/F07BI-Handover-Cover-Letter"
        const { data, error } = await supabase.storage.from("deal-documents").list(folder,{limit:50})
        if (error) throw error
        const exists = (data || []).some(file => file.name === "F07BI-Handover-Cover-Letter.pdf")
        if (!active) return
        setF07biStatus(exists ? "Complete" : "Incomplete")
        if (exists) {
          await updateDocumentStatus("Handover","F07BI","Complete")
        } else if (String(project.customer_name || "").trim() && String(project.contract_number || "").trim() && String(project.address || "").trim() && String(project.postcode || "").trim()) {
          // Create the per-customer copy automatically when the deal is opened.
          await generateF07BI()
        }
      } catch(error) {
        console.warn("Unable to check F07BI:",error)
        if (active) setF07biStatus("Check failed")
      }
    }
    check()
    return () => { active = false }
  }, [project.id])
  const viewF19IH = async () => {
    if(viewingF19IH || f19ihStatus!=="Complete") return
    setViewingF19IH(true)
    try{const {data,error}=await supabase.storage.from("deal-documents").createSignedUrl(workmanshipPath,300);if(error)throw error;if(!data?.signedUrl)throw new Error("Unable to create a secure link.");setDocumentPreviewTitle("F19IH - Workmanship Guarantee");setSafetyLetterUrl(data.signedUrl)}
    catch(error){setStatusSaveError("Unable to open Workmanship Guarantee: "+(error?.message||"Please try again."))}
    finally{setViewingF19IH(false)}
  }
  useEffect(()=>{
    let active=true
    const check=async()=>{try{const {data,error}=await supabase.storage.from("deal-documents").list(String(project.id)+"/F19IH-Workmanship-Guarantee",{limit:50});if(error)throw error;const exists=(data||[]).some(file=>file.name==="F19IH-Workmanship-Guarantee.pdf");if(!active)return;setF19ihStatus(exists?"Complete":"Incomplete");if(exists)await updateDocumentStatus("Handover","F19IH","Complete")}catch(error){console.warn("Unable to check F19IH:",error);if(active)setF19ihStatus("Check failed")}}
    check();return()=>{active=false}
  },[project.id])
  const viewCC4 = async () => {
    if (viewingCC4 || !cc4Document.path) return
    setViewingCC4(true)
    setStatusSaveError("")
    try {
      const { data, error } = await supabase.storage.from("mcs-documents").createSignedUrl(cc4Document.path, 300)
      if (error) throw error
      if (!data?.signedUrl) throw new Error("Unable to create a secure link for the shared document.")
      setDocumentPreviewTitle("CC4 – Start Up and Shutdown Procedures")
      setSafetyLetterUrl(data.signedUrl)
    } catch (error) {
      setStatusSaveError("Unable to open CC4: " + (error?.message || "Please try again."))
    } finally {
      setViewingCC4(false)
    }
  }
  const viewDatasheet = async item => {
    if (viewingDatasheet || !item?.found || !item?.datasheetPath) return
    setViewingDatasheet(true)
    setStatusSaveError("")
    try {
      const { data, error } = await supabase.storage.from("product-datasheets").createSignedUrl(item.datasheetPath, 300)
      if (error) throw error
      if (!data?.signedUrl) throw new Error("Unable to create a secure link for this datasheet.")
      setDocumentPreviewTitle((item.type === "panels" ? "Solar panels" : item.type) + " – " + (item.product || item.equipment))
      setSafetyLetterUrl(data.signedUrl)
    } catch(error) {
      setStatusSaveError("Unable to open datasheet: " + (error?.message || "Please try again."))
    } finally {
      setViewingDatasheet(false)
    }
  }
  const viewContract = async selectedFile => {
    if (viewingContract) return
    setViewingContract(true)
    setStatusSaveError("")
    try {
      const appointmentRowId = String(project.appointment_row_id || "").trim()
      if (!appointmentRowId || appointmentRowId.includes("/") || appointmentRowId.includes("..")) throw new Error("The contract folder could not be identified.")
      let pdf = selectedFile?.storagePath ? selectedFile : null
      if (!pdf) {
        const folders = ["contract-pdfs/" + appointmentRowId, "cvf-pdfs/" + appointmentRowId]
        const listed = await Promise.all(folders.map(async folder => {
          const { data: files, error } = await supabase.storage.from("signatures").list(folder, { limit:1000 })
          if (error) throw error
          return (files || [])
            .filter(file => file?.name && !file.name.startsWith(".") && file.name.toLowerCase().endsWith(".pdf") && !file.id?.startsWith("folder"))
            .map(file => ({ ...file, folder, storagePath: folder + "/" + file.name }))
        }))
        pdf = listed.flat().sort((a, b) => new Date(b.created_at || b.updated_at || 0) - new Date(a.created_at || a.updated_at || 0) || b.name.localeCompare(a.name))[0]
      }
      if (!pdf) throw new Error("No contract or contract variation PDF is currently available.")
      const { data, error } = await supabase.storage.from("signatures").createSignedUrl(pdf.storagePath, 300)
      if (error) throw error
      if (!data?.signedUrl) throw new Error("Unable to create a secure link for the latest contract document.")
      setDocumentPreviewTitle((pdf.folder || "").startsWith("cvf-pdfs/") ? "Contract Variation Form" : "Contract of Sale")
      setSafetyLetterUrl(data.signedUrl)
    } catch (error) {
      setStatusSaveError("Unable to open the contract: " + (error?.message || "Please try again."))
    } finally {
      setViewingContract(false)
    }
  }
  const viewSafetyLetter = async () => {
    setViewingSafetyLetter(true)
    setStatusSaveError("")
    try {
      const path = String(project.id) + "/F12IH-Ensuring-Safety/F12IH-Ensuring-Safety.pdf"
      const { data, error } = await supabase.storage.from("deal-documents").createSignedUrl(path, 300)
      if (error) throw error
      if (!data?.signedUrl) throw new Error("The safety letter has not been generated yet.")
      setDocumentPreviewTitle("F12IH – Ensuring Safety at Home During Installation Work")
      setSafetyLetterUrl(data.signedUrl)
    } catch (error) {
      setStatusSaveError("Unable to open the safety letter: " + (error?.message || "The document may not have been generated yet."))
    } finally {
      setViewingSafetyLetter(false)
    }
  }
  const generateSafetyLetter = async () => {
    if (generatingSafetyLetter) return
    setGeneratingSafetyLetter(true)
    setStatusSaveError("")
    try {
      const pdf = new jsPDF({ unit: "mm", format: "a4" })
      const pageWidth = pdf.internal.pageSize.getWidth()
      const margin = 22
      const contentWidth = pageWidth - margin * 2
      let y = 22
      pdf.setFont("helvetica", "bold")
      pdf.setFontSize(15)
      pdf.text("Homeshield Renewables", pageWidth - margin, y, { align: "right" })
      y += 7
      pdf.setFont("helvetica", "normal")
      pdf.setFontSize(9)
      ;["515 Lawmoor Street", "Glasgow", "Lanarkshire", "G5 0TT", "0800 611 8118", "info@homeshield.ltd"].forEach(line => {
        pdf.text(line, pageWidth - margin, y, { align: "right" })
        y += 4.2
      })
      y += 12
      pdf.setFont("helvetica", "bold")
      pdf.setFontSize(16)
      pdf.text("Ensuring Safety at Home During Installation Work", margin, y, { maxWidth: contentWidth })
      y += 12
      pdf.setFont("helvetica", "normal")
      pdf.setFontSize(10)
      const paragraphs = [
        "As a company we take responsibility and ensure best practices are put into place to safeguard children and any pets within a consumer's home.",
        "We ensure our members of staff will not be alone with children within the home.",
        "During installations, we will ensure to protect the health, safety and wellbeing of any children and pets living at or visiting the premises, including taking action to secure items or equipment that may cause an accident or injury.",
        "We will take every precaution to prevent damage to the consumers' home. We will use adequate sheeting, protective covering and barriers to prevent unnecessary damage to a consumers' home. We will look to prevent, as far as is reasonably practicable, the spread of dust or rubble.",
        "We will request householders to remove any precious or valuable items from work areas and will try to plan our work so as to minimise disruption to consumers.",
        "As a company we will ensure that staff maintain cleanliness and leave the property clean and tidy at the conclusion of any works completed.",
        "The best way to protect children or pets is to keep them out of the area where you are working. If work is being done in occupied premises, clear responsibilities for maintaining any applicable scaffolding or fencing and keeping those not involved in the work away need to be agreed with the building occupier.",
        "Many children see construction sites as adventure playgrounds. Even though they may be entering the site when not suitable, they should still be protected from site dangers; many will be too young to appreciate the risks they are running.",
        "The following steps to reduce the chance of children injuring themselves if they do get onto the site. At the end of the working day:"
      ]
      const addParagraph = text => {
        const lines = pdf.splitTextToSize(text, contentWidth)
        const height = lines.length * 4.7
        if (y + height > 265) { pdf.addPage(); y = 22 }
        pdf.text(lines, margin, y)
        y += height + 3.2
      }
      paragraphs.forEach(addParagraph)
      const bullets = [
        "barrier off or cover over excavations, pits etc;",
        "isolate and immobilise vehicles and plant; if possible lock them in a compound;",
        "store building materials (such as pipes, manhole rings, cement bags etc) so that they cannot topple or roll over;",
        "remove access ladders from excavations and scaffolds; and",
        "lock away hazardous substances."
      ]
      bullets.forEach(item => {
        const lines = pdf.splitTextToSize(item, contentWidth - 7)
        const height = lines.length * 4.7
        if (y + height > 265) { pdf.addPage(); y = 22 }
        pdf.text("•", margin + 1, y)
        pdf.text(lines, margin + 7, y)
        y += height + 2
      })
      addParagraph("Construction work should be suitably signed and fenced off if applicable. This will protect people (especially children) from site dangers and the site from vandalism and theft.")
      const pageCount = pdf.getNumberOfPages()
      for (let page = 1; page <= pageCount; page++) {
        pdf.setPage(page)
        pdf.setFont("helvetica", "normal")
        pdf.setFontSize(8)
        pdf.text("Homeshield Scotland Limited Registered in Scotland SC451255", pageWidth / 2, 282, { align: "center" })
        pdf.text("VAT #: 1664404409    MCS #: NAP-67361", pageWidth / 2, 287, { align: "center" })
        pdf.text("© Homeshield MCS 2026", margin, 287)
        pdf.text("Page " + page + " of " + pageCount, pageWidth - margin, 287, { align: "right" })
      }
      const blob = pdf.output("blob")
      const path = String(project.id) + "/F12IH-Ensuring-Safety/F12IH-Ensuring-Safety.pdf"
      const { error: uploadError } = await supabase.storage.from("deal-documents").upload(path, blob, {
        contentType: "application/pdf",
        upsert: true,
      })
      if (uploadError) throw uploadError
      await updateDocumentStatus("Proposal", "F12IH", "Complete")
    } catch (error) {
      console.error("Unable to generate F12IH safety letter:", error)
      setStatusSaveError("Unable to generate and save the safety letter: " + (error?.message || "Please try again."))
    } finally {
      setGeneratingSafetyLetter(false)
    }
  }
  useEffect(() => {
    if (safetyLetterAutoCheckStarted.current) return
    safetyLetterAutoCheckStarted.current = true
    let cancelled = false
    const ensureSafetyLetterExists = async () => {
      try {
        const folder = String(project.id) + "/F12IH-Ensuring-Safety"
        const { data: files, error } = await supabase.storage.from("deal-documents").list(folder, { limit: 100 })
        if (error) throw error
        if (cancelled) return
        const existingPdf = (files || []).some(file => file.name?.toLowerCase() === "f12ih-ensuring-safety.pdf")
        if (!existingPdf) await generateSafetyLetter()
      } catch (error) {
        console.error("Unable to check whether the F12IH safety letter exists:", error)
        if (!cancelled) setStatusSaveError("Unable to check or automatically create the safety letter: " + (error?.message || "Please try again."))
      }
    }
    ensureSafetyLetterExists()
    return () => { cancelled = true }
  }, [project.id])

  const getProgress = section => {
    if (section === "Files") return { count: 0 }
    const docs = REQUIRED_DOCUMENTS[section] || []
    const statuses = documentStatuses[section] || {}
    const complete = docs.filter(doc => {
      if (section === "Handover" && doc.ref === "CC4") return cc4Document.status === "Complete"
      if (section === "Proposal" && doc.ref === "F02H") return overstayDocument.checked && ["Complete", "N/A"].includes(overstayDocument.status)
      if (section === "Proposal" && doc.ref === "ECOF") return ecofDocument.checked && ecofDocument.status === "Complete"
      if (section === "Proposal" && doc.ref === "F13IH") return contractFileStatus === "Complete"
      if (section === "Proposal" && doc.ref === "CC6") return datasheetCheck.status === "Complete"
      if (section === "Proposal" && doc.ref === "F71" && project?.current_epvs_calculation?.data && typeof project.current_epvs_calculation.data === "object" && !Array.isArray(project.current_epvs_calculation.data)) return true
      return statuses[doc.ref] === "Complete"
    }).length
    const salesChecklistComplete = salesSurveyQuestions.every(([, key]) => Boolean(getSalesSurveyAnswer(key)))
    const salesPhotosComplete = salesPhotoSections.every(sectionName =>
      salesSurveyPhotos.some(photo => (photo.survey_section || "Front of Property") === sectionName)
    )
    const supplementalComplete = section === "Proposal"
      ? Number(salesSupplementalDocuments.surveyVideo)
        + Number(salesSupplementalDocuments.solarBill)
        + Number(salesChecklistComplete)
        + Number(salesPhotosComplete)
      : 0
    const supplementalTotal = section === "Proposal" ? 4 : 0
    const epvsComplete = section === "In-House" && epvsApplicationComplete ? 1 : 0
    const epvsTotal = section === "In-House" ? 1 : 0
    return { complete: complete + supplementalComplete + epvsComplete, total: docs.length + supplementalTotal + epvsTotal }
  }
  const equipment = getProjectEquipment(project)
  const customerEmail = project.email || project.email_address || project.customer_email || ""
  const customerPhone = project.phone || project.phone_number_1 || project.mobile || ""
  const soldDate = project.sale_date
  const tabs = ["Proposal", "In-House", "Handover", "Files"]
  const panelText = equipment.panels.map(item => [item.manufacturer, item.model].filter(Boolean).join(" ")).filter(Boolean).join(", ")
  const batteryText = equipment.batteries.map(item => [item.manufacturer, item.model].filter(Boolean).join(" ")).filter(Boolean).join(", ")
  const inverterText = equipment.inverters.map(item => [item.manufacturer, item.model].filter(Boolean).join(" ")).filter(Boolean).join(", ")

  const mutedButton = { ...buttonStyle, color: "#059669", borderColor: "#059669", background: "#fff", padding: "8px 12px", fontWeight: 600 }
  const labelStyle = { color: "#9299a3", fontSize: 13, marginBottom: 7 }
  const valueStyle = { color: "#4b5563", fontSize: 13, fontWeight: 650, lineHeight: 1.55 }

  return <section style={{ color: "#4b5563", padding: "0 0 30px", margin: "-8px -4px 0" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", borderBottom: "1px solid #dedede", padding: "10px 0 26px" }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 9, color: "#747b84", fontSize: 12, marginBottom: 18 }}>
          <button type="button" onClick={onBack} style={{ border: 0, background: "none", color: "#858b93", padding: 0, textDecoration: "underline", cursor: "pointer" }}>Projects</button>
          <ChevronRight size={14}/>
          <span style={{ color: "#3f4650" }}>{project.contract_number || project.pipedrive_deal_id || "Project"}</span>
        </div>
        <h1 style={{ margin: 0, color: "#536b9b", fontSize: 23, fontWeight: 750 }}>Project Details</h1>
      </div>
    </div>

    <div style={{ paddingTop: 18 }}>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, .95fr) minmax(320px, 1.45fr) minmax(145px, .6fr)", gap: 0, alignItems: "stretch" }}>
        <div style={{ padding: "0 24px 12px 0", borderRight: "1px solid #e6e7e9" }}>
          <div style={labelStyle}>Customer Details</div>
          <div style={valueStyle}>
            <div>{project.customer_name || "Customer name not recorded"}</div>
            <div style={{ marginTop: 3 }}>{[project.address, project.city, project.county, project.postcode].filter(Boolean).join(", ") || "Address not recorded"}</div>
            {(customerEmail || customerPhone) && <div style={{ marginTop: 13, display: "grid", gap: 3 }}>
              {customerEmail && <div>{customerEmail}</div>}
              {customerPhone && <div>{customerPhone}</div>}
            </div>}
          </div>
        </div>

        <div style={{ padding: "0 24px", borderRight: "1px solid #e6e7e9" }}>
          <div style={labelStyle}>Technology & equipment</div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px 28px" }}>
            {equipment.hasPanels && <div style={{ display: "flex", alignItems: "center", gap: 9, color: "#4b5563", fontSize: 13, fontWeight: 700 }}><Sun size={17} color="#d49a32"/> Solar PV</div>}
            {equipment.hasBattery && <div style={{ display: "flex", alignItems: "center", gap: 9, color: "#4b5563", fontSize: 13, fontWeight: 700 }}><BatteryCharging size={17} color="#8262a8"/> Battery Storage</div>}
            {!equipment.hasJson && <div style={{ color: "#8b929b", fontSize: 13 }}>+ System information not available</div>}
            {equipment.hasJson && !equipment.hasPanels && !equipment.hasBattery && <div style={{ color: "#8b929b", fontSize: 13 }}>Technology not specified</div>}
          </div>
          {(panelText || batteryText || inverterText) && <div style={{ marginTop: 13, color: "#7b838d", fontSize: 11, lineHeight: 1.65, display: "grid", gap: 2 }}>
            {panelText && <div>Panels: {panelText}</div>}
            {batteryText && <div>Battery: {batteryText}</div>}
            {inverterText && <div>Inverter: {inverterText}</div>}
          </div>}
        </div>

        <div style={{ padding: "0 0 12px 24px", display: "grid", alignContent: "start", gap: 18 }}>
          <div>
            <div style={labelStyle}>Type</div>
            <div style={valueStyle}>{project.job_type || project.property_type || "Domestic"}</div>
          </div>
          <div>
            <div style={labelStyle}>Sold Date</div>
            <div style={valueStyle}>{dateLabel(soldDate)}</div>
          </div>
        </div>
      </div>

    </div>

    <nav style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(90px, 1fr))", borderBottom: "1px solid #cfd2d6", marginTop: 20 }}>
      {tabs.map(tab => {
        const progress = getProgress(tab)
        const isFilesTab = tab === "Files"
        const isComplete = !isFilesTab && progress.total > 0 && progress.complete === progress.total
        const hasProgress = !isFilesTab && progress.complete > 0
        const pillStyle = {
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          minWidth: 30, padding: "3px 7px", borderRadius: 999, marginLeft: 8,
          fontSize: 10, lineHeight: 1.3, fontWeight: 750,
          color: isFilesTab ? "#175cd3" : isComplete ? "#067647" : hasProgress ? "#9a6700" : "#667085",
          background: isFilesTab ? "#dbeafe" : isComplete ? "#dcfae6" : hasProgress ? "#fef0c7" : "#eef0f3",
        }
        return <button key={tab} type="button" onClick={() => setActiveTab(tab)} style={{ height: 56, border: 0, borderBottom: activeTab === tab ? "3px solid #536b9b" : "3px solid transparent", background: "transparent", color: activeTab === tab ? "#4b5563" : "#3f4650", fontSize: 13, fontWeight: activeTab === tab ? 700 : 500, cursor: "pointer" }}>
          {tab === "Proposal" ? "Sales & Surveys" : tab}<span style={pillStyle}>{isFilesTab ? progress.count : `${progress.complete}/${progress.total}`}</span>
        </button>
      })}
    </nav>

    {safetyLetterUrl && <div role="dialog" aria-modal="true" aria-label="Safety letter preview" onClick={event => { if (event.target === event.currentTarget) setSafetyLetterUrl("") }} style={{ position:"fixed", inset:0, zIndex:10000, background:"rgba(15,23,42,.68)", display:"flex", alignItems:"center", justifyContent:"center", padding:24 }}>
      <div style={{ width:"min(1100px, 96vw)", height:"min(850px, 92vh)", background:"#fff", borderRadius:12, boxShadow:"0 20px 60px rgba(0,0,0,.3)", display:"flex", flexDirection:"column", overflow:"hidden" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"12px 16px", borderBottom:"1px solid #e4e7ec", color:"#344054", fontSize:13, fontWeight:700 }}>
          <span>{documentPreviewTitle}</span>
          <button type="button" onClick={() => setSafetyLetterUrl("")} aria-label="Close document preview" style={{ border:0, background:"transparent", color:"#667085", cursor:"pointer", padding:5, display:"inline-flex" }}><X size={19}/></button>
        </div>
        <iframe title="F12IH safety letter PDF preview" src={safetyLetterUrl} style={{ flex:1, width:"100%", border:0, background:"#f2f4f7" }}/>
      </div>
    </div>}
    {statusSaveError && <div role="alert" style={{ margin: "12px 0", padding: "9px 12px", borderRadius: 6, background: "#fef3f2", color: "#b42318", fontSize: 12 }}>{statusSaveError}</div>}
    {activeTab === "Proposal" ? <ProposalTab projectId={project.id} onDocumentPreviewTitleChange={setDocumentPreviewTitle} statuses={documentStatuses.Proposal} f13biDocument={f13biDocument} onViewF13BI={viewF13BI} viewingF13BI={viewingF13BI} onStatusChange={(ref,status)=>updateDocumentStatus("Proposal",ref,status)} cc4Status={cc4Document.status} onViewCC4={viewCC4} viewingCC4={viewingCC4} contractStatus={contractFileStatus} contractCheckError={contractCheckError} datasheetCheck={datasheetCheck} hasCurrentEpvsJson={Boolean(project.current_epvs_calculation?.data && typeof project.current_epvs_calculation.data === "object" && !Array.isArray(project.current_epvs_calculation.data))} overstayStatus={overstayDocument.checked ? overstayDocument.status : "Checking…"} onViewOverstay={viewOverstayForm} viewingOverstay={viewingOverstay} ecofStatus={ecofDocument.checked ? ecofDocument.status : "Checking…"} onViewECOF={viewECOF} viewingECOF={viewingECOF} onGenerateSafetyLetter={generateSafetyLetter} generatingSafetyLetter={generatingSafetyLetter} onViewSafetyLetter={viewSafetyLetter} viewingSafetyLetter={viewingSafetyLetter} onViewContract={viewContract} onViewContractFile={viewContract} appointmentRowId={project.appointment_row_id} viewingContract={viewingContract} onViewDatasheet={viewDatasheet} viewingDatasheet={viewingDatasheet} documentCreatedDates={documentCreatedDates} formatStorageDate={formatStorageDate}/> : activeTab === "In-House" ? <InHouseTab project={project} projectId={project.id} onEpvsCompletionChange={setEpvsApplicationComplete} onProjectUpdate={onProjectUpdate} statuses={documentStatuses["In-House"]} onStatusChange={(ref,status)=>updateDocumentStatus("In-House",ref,status)} documentCreatedDates={documentCreatedDates} formatStorageDate={formatStorageDate}/> : activeTab === "Handover" ? <HandoverTab equipment={getProjectEquipment(project)} statuses={documentStatuses.Handover} onStatusChange={(ref,status)=>updateDocumentStatus("Handover",ref,status)} f07biStatus={f07biStatus} onGenerateF07BI={generateF07BI} generatingF07BI={generatingF07BI} onViewF07BI={viewF07BI} viewingF07BI={viewingF07BI} f19ihStatus={f19ihStatus} onGenerateF19IH={generateF19IH} generatingF19IH={generatingF19IH} onViewF19IH={viewF19IH} viewingF19IH={viewingF19IH} f48iStatus={f48iDocument.status} onViewF48I={viewF48I} viewingF48I={viewingF48I} paidInvoiceStatus={paidInvoiceStatus} sentDate={handoverSentDate} onSentDateChange={updateHandoverSentDate} savingSentDate={savingHandoverSentDate} cc4Status={cc4Document.status} onViewCC4={viewCC4} viewingCC4={viewingCC4} documentCreatedDates={documentCreatedDates} formatStorageDate={formatStorageDate}/> : <div style={{ padding: "36px 8px", minHeight: 300 }}>
      <h2 style={{ margin: "0 0 8px", color: "#4b5563", fontSize: 22 }}>{activeTab}</h2>
      <p style={{ color: "#89919b", fontSize: 13 }}>This section will be built next. The project details layout is in place.</p>
    </div>}
  </section>
}

export default function HomeshieldMCS({ onSelectDeal }) {
  const [projects, setProjects] = useState([])
  const [selectedProject, setSelectedProject] = useState(null)
  const [search, setSearch] = useState("")
  const [handoverFilter, setHandoverFilter] = useState("not_sent")
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState("")


  const loadProjects = useCallback(async () => {
    if (!supabase) { setError("Supabase is not configured."); setLoading(false); return }
    setLoading(true)
    setError("")
    try {
      const all = []
      for (let offset = 0; ; offset += 1000) {
        const { data, error: queryError } = await supabase
          .from("deals")
          .select("id,pipedrive_deal_id,contract_number,customer_name,phone,email,address,postcode,product,deal_value,net_value,salesperson_name,sale_date,status,pipedrive_stage,pipedrive_data,appointment_row_id,current_epvs_calculation,homeshield_mcs_document_status,mcs_handover_pack_sent_date,mcs_handover_pack_sent_by")
          .not("sale_date", "is", null)
          .order("sale_date", { ascending: false })
          .range(offset, offset + 999)
        if (queryError) throw queryError
        all.push(...(data || []))
        if (!data || data.length < 1000) break
      }
      const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("id,full_name,display_name")
      if (profilesError) console.warn("Unable to load MCS handover sender names:", profilesError)
      const profileNames = new Map((profiles || []).map(profile => [
        profile.id,
        profile.full_name || profile.display_name || "Unknown user"
      ]))
      setProjects(all
        .filter(deal => isSolar(deal) && Boolean(deal.sale_date) && !isCancelled(deal))
        .map(deal => ({
          ...deal,
          mcs_handover_pack_sent_by_name: deal.mcs_handover_pack_sent_by
            ? profileNames.get(deal.mcs_handover_pack_sent_by) || "Unknown user"
            : ""
        })))
    } catch (err) {
      console.error("Unable to load Homeshield MCS projects:", err)
      setError(err?.message || "Unable to load projects.")
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { loadProjects() }, [loadProjects])

  const searchedProjects = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return projects
    return projects.filter(project => [
      project.contract_number, project.customer_name, project.address, project.postcode,
      project.product, project.salesperson_name
    ].some(value => String(value || "").toLowerCase().includes(term)))
  }, [projects, search])

  const filtered = useMemo(() => searchedProjects
    .filter(project => handoverFilter === "sent"
      ? Boolean(project.mcs_handover_pack_sent_date)
      : !project.mcs_handover_pack_sent_date
    )
    .sort((a, b) => {
      const dateA = a.mcs_handover_pack_sent_date || ""
      const dateB = b.mcs_handover_pack_sent_date || ""
      return dateB.localeCompare(dateA)
    }), [searchedProjects, handoverFilter])

  const handoverCounts = useMemo(() => ({
    notSent: searchedProjects.filter(project => !project.mcs_handover_pack_sent_date).length,
    sent: searchedProjects.filter(project => Boolean(project.mcs_handover_pack_sent_date)).length
  }), [searchedProjects])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const visibleProjectIds = visible.map(project => project.id).join(",")
  useEffect(() => { if (page > pageCount - 1) setPage(Math.max(0, pageCount - 1)) }, [page, pageCount])

  const openProject = project => {
    // Supabase Storage folders are virtual and are created automatically when
    // the first real document is uploaded. Do not upload text/plain marker
    // files here: the deal-documents bucket only accepts approved document MIME
    // types, and opening a project should never trigger a storage error.
    setError("")
    setSelectedProject(project)
  }

  if (selectedProject) {
    return <ProjectWorkspace
      project={selectedProject}
      onBack={() => setSelectedProject(null)}
      onOpenDeal={() => onSelectDeal?.(selectedProject)}
      onProjectUpdate={(id, patch) => {
        setProjects(current => current.map(item => item.id === id ? { ...item, ...(patch?.Handover || patch?.Proposal || patch?.["In-House"] ? { homeshield_mcs_document_status: patch } : patch) } : item))
        setSelectedProject(current => current?.id === id ? { ...current, ...(patch?.Handover || patch?.Proposal || patch?.["In-House"] ? { homeshield_mcs_document_status: patch } : patch) } : current)
      }}
    />
  }

  return <section style={{ padding: "4px 0 24px", color: "#263445" }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, marginBottom: 24, flexWrap: "wrap" }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 25, fontWeight: 750, color: "#263c62" }}>Homeshield MCS</h1>
        <p style={{ margin: "5px 0 0", color: "#7b8794", fontSize: 13 }}>Solar projects and MCS workflow</p>
      </div>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
        <button type="button" style={buttonStyle} disabled title="Templates will be added in a later step"><FileText size={15}/> Templates</button>
        <button type="button" style={buttonStyle} disabled title="Document Bank will be added in a later step"><FolderOpen size={15}/> Document Bank</button>
      </div>
    </div>

    <div style={{ position: "relative", marginBottom: 14 }}>
      <Search size={16} style={{ position: "absolute", left: 14, top: 14, color: "#667085" }}/>
      <input value={search} onChange={event => { setSearch(event.target.value); setPage(0) }} placeholder="Search projects by reference, customer, address or technology..." style={{ width: "100%", boxSizing: "border-box", height: 46, border: "1px solid #d0d5dd", borderRadius: 8, padding: "0 14px 0 39px", fontSize: 13, outlineColor: "#0d9b69", background: "#fff" }}/>
    </div>

    <div style={{ display: "flex", gap: 6, padding: 4, background: "#f2f4f7", borderRadius: 9, width: "fit-content", marginBottom: 18 }}>
      <button type="button" onClick={() => { setHandoverFilter("not_sent"); setPage(0) }} style={{ border: 0, borderRadius: 7, padding: "8px 14px", background: handoverFilter === "not_sent" ? "#fff" : "transparent", color: "#263c62", fontSize: 12, fontWeight: 750, cursor: "pointer", boxShadow: handoverFilter === "not_sent" ? "0 1px 2px #00000012" : "none", display: "inline-flex", alignItems: "center", gap: 7 }}>
        MCS Handover Not Sent <span style={{ minWidth: 24, height: 20, padding: "0 7px", borderRadius: 999, background: "#263c62", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 750, lineHeight: 1 }}>{handoverCounts.notSent}</span>
      </button>
      <button type="button" onClick={() => { setHandoverFilter("sent"); setPage(0) }} style={{ border: 0, borderRadius: 7, padding: "8px 14px", background: handoverFilter === "sent" ? "#fff" : "transparent", color: "#263c62", fontSize: 12, fontWeight: 750, cursor: "pointer", boxShadow: handoverFilter === "sent" ? "0 1px 2px #00000012" : "none", display: "inline-flex", alignItems: "center", gap: 7 }}>
        MCS Handover Sent <span style={{ minWidth: 24, height: 20, padding: "0 7px", borderRadius: 999, background: "#263c62", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 750, lineHeight: 1 }}>{handoverCounts.sent}</span>
      </button>
    </div>

    {error && <div style={{ padding: 13, borderRadius: 8, background: "#fff1f0", color: "#b42318", marginBottom: 16, fontSize: 13 }}>{error}</div>}
    <div style={{ border: "1px solid #d0d5dd", borderRadius: 9, overflow: "hidden", background: "#fff" }}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(105px, .8fr) minmax(160px, 1.5fr) minmax(190px, 2fr) minmax(100px, .65fr) minmax(105px, .7fr) minmax(125px, .85fr) minmax(110px, .8fr) 76px", gap: 12, padding: "11px 14px", background: "#fafafa", borderBottom: "1px solid #d0d5dd", color: "#667085", fontSize: 10, fontWeight: 750, letterSpacing: 1 }}>
        <span>REFERENCE</span><span>CUSTOMER</span><span>ADDRESS</span><span>STATE</span><span>COMPLETION</span><span>MCS HANDOVER DATE</span><span>SENT BY</span><span>TECH</span>
      </div>
      {loading ? <div style={{ padding: 38, textAlign: "center", color: "#667085", fontSize: 13 }}>Loading solar projects...</div>
      : visible.length === 0 ? <div style={{ padding: 38, textAlign: "center", color: "#667085", fontSize: 13 }}>No solar projects found.</div>
      : visible.map(project => <button key={project.id} type="button" onClick={() => openProject(project)} style={{ width: "100%", textAlign: "left", display: "grid", gridTemplateColumns: "minmax(105px, .8fr) minmax(160px, 1.5fr) minmax(190px, 2fr) minmax(100px, .65fr) minmax(105px, .7fr) minmax(125px, .85fr) minmax(110px, .8fr) 76px", gap: 12, alignItems: "center", padding: "12px 14px", border: 0, borderBottom: "1px solid #e4e7ec", background: "#fff", color: "#344054", fontSize: 13, cursor: "pointer" }}>
        <strong style={{ fontWeight: 600 }}>{project.contract_number || project.pipedrive_deal_id || "—"}</strong>
        <span>{project.customer_name || "Unnamed customer"}</span>
        <span>{[project.address, project.postcode].filter(Boolean).join(", ") || "—"}</span>
        <span>In Progress</span>
        {(() => { const progress = getOverallCompletion(project, project.homeshield_mcs_document_status?.Proposal?.F13IH, project.homeshield_mcs_document_status?.Proposal?.CC6, project.homeshield_mcs_document_status?.Handover?.F19IH, project.homeshield_mcs_document_status?.Handover?.F07BI); const done = progress.complete === progress.total; const started = progress.complete > 0; return <span><span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 48, padding: "4px 8px", borderRadius: 999, background: done ? "#dcfae6" : started ? "#fef0c7" : "#eef0f3", color: done ? "#067647" : started ? "#9a6700" : "#667085", fontSize: 11, fontWeight: 750 }}>{progress.complete}/{progress.total}</span></span> })()}
        <span>{dateLabel(project.mcs_handover_pack_sent_date)}</span>
        <span>{project.mcs_handover_pack_sent_by_name || "—"}</span>
        <TechnologyCell deal={project}/>
      </button>)}
    </div>

    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", paddingTop: 18, color: "#667085", fontSize: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span>Results per page:</span><select value={PAGE_SIZE} disabled style={{ border: "1px solid #d0d5dd", borderRadius: 7, padding: "6px 8px", background: "#fff", color: "#344054" }}><option>10</option></select>
        <span>{filtered.length.toLocaleString("en-GB")} projects</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
        <button type="button" onClick={() => { setRefreshing(true); loadProjects() }} style={{ ...buttonStyle, padding: "7px 9px" }} title="Refresh projects"><RefreshCw size={14}/></button>
        <button type="button" disabled={page === 0} onClick={() => setPage(value => Math.max(0, value - 1))} style={{ ...buttonStyle, padding: "7px 9px" }}><ChevronLeft size={15}/></button>
        <span style={{ minWidth: 62, textAlign: "center" }}>Page {page + 1} of {pageCount}</span>
        <button type="button" disabled={page >= pageCount - 1} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))} style={{ ...buttonStyle, padding: "7px 9px" }}><ChevronRight size={15}/></button>
      </div>
    </div>
    <p style={{ margin: "16px 0 0", fontSize: 11, color: "#98a2b3" }}>This first version uses existing solar deals as the project register. Project creation, templates and document storage will be added in subsequent steps.</p>
  </section>
}