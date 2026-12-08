import React, { useCallback, useEffect, useMemo, useState } from "react"
import { Search, RefreshCw, Sun, BatteryCharging, ChevronLeft, ChevronRight, FileText, FolderOpen, Plus, Upload, Download, Info } from "lucide-react"
import { supabase } from "../lib/supabase"

const PAGE_SIZE = 10
const isSolar = deal => /solar|photovoltaic|\bpv\b/i.test(String(deal.product || "") + " " + String(deal.pipedrive_data?.product || ""))
const isCancelled = deal => /customer\s+cancelled|\bdecline\b/i.test(String(deal.status || "") + " " + String(deal.pipedrive_stage || "") + " " + String(deal.pipedrive_data?.status || "") + " " + String(deal.pipedrive_data?.stage || ""))
const getTechnology = deal => {
  // Match the deal's current EPVS JSON, using the original snapshot only
  // where a current calculation has not yet been created.
  const calculation = deal?.current_epvs_calculation || deal?.original_epvs_calculation
  const data = calculation?.data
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
  const calculation = project?.current_epvs_calculation || project?.updated_epvs_calculation || project?.original_epvs_calculation
  const data = calculation?.data || {}
  const hardware = data?.openSolar?.hardware || data?.open_solar?.hardware || data?.hardware || {}
  const panels = Array.isArray(hardware.panels) ? hardware.panels : []
  const batteries = Array.isArray(hardware.batteries) ? hardware.batteries : []
  const inverters = Array.isArray(hardware.inverters) ? hardware.inverters : []
  const panelCount = (Array.isArray(data.arrays) ? data.arrays : []).reduce((sum, array) => sum + (Number(array?.panelCount ?? array?.panel_count ?? 0) || 0), 0)
  const hasPanels = panels.length > 0 || panelCount > 0 || Number(data.panelQuantity) > 0
  const hasBattery = batteries.length > 0 || Number(data.batteryQuantity) > 0 || Number(data.batteryCapacity) > 0
  return { hasJson: Boolean(calculation?.data && typeof calculation.data === "object"), hasPanels, hasBattery, panels, batteries, inverters }
}

const PROPOSAL_DOCUMENTS = [
  { ref: "F07AI", name: "Covering Letter", panels: true, battery: true, refresh: true },
  { ref: "F13IH", name: "Contract of Sale (inc. Cancellation Form)", panels: true, battery: true, refresh: true },
  { ref: "F72", name: "Solar PV & Battery Quotation", panels: false, battery: true, refresh: true },
  { ref: "F12IH", name: "Ensuring Safety at Home During Installation Work", panels: true, battery: true, refresh: true },
  { ref: "F71", name: "Solar PV & Battery Performance Estimate", panels: false, battery: true, refresh: true },
  { ref: "CC1", name: "Consumer Code Leaflet", panels: true, battery: true, refresh: false },
  { ref: "CC6", name: "Manufacturers Data Sheets", panels: true, battery: true, refresh: false },
  { ref: "CCMP", name: "Miscellaneous Proposal Documents", panels: true, battery: true, refresh: false },
]

function ProposalTab({ statuses, onStatusChange, contractStatus = null, datasheetCheck = null }) {
  const statusOptions = ["Incomplete", "In Progress", "N/A", "Included elsewhere", "Complete"]
  const headerStyle = { padding: "9px 12px", background: "#fafafa", color: "#667085", fontSize: 10, fontWeight: 750, letterSpacing: 1, textAlign: "left", borderBottom: "1px solid #d0d5dd" }
  const cellStyle = { padding: "10px 12px", borderBottom: "1px solid #d0d5dd", fontSize: 12, color: "#475467", verticalAlign: "middle" }
  const smallButton = { border: 0, borderRadius: 6, background: "#e4e7ec", color: "#667085", width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "not-allowed", opacity: .8 }
  const statusStyle = { width: 156, border: "1px solid #d0d5dd", borderRadius: 5, padding: "8px 8px", color: "#475467", background: "#fff", fontSize: 11 }
  const [expandedDatasheets, setExpandedDatasheets] = useState(false)
  const autoStatusStyle = status => ({ display:"inline-flex", alignItems:"center", gap:6, minWidth:130, padding:"8px 10px", border:"1px solid #d0d5dd", borderRadius:5, background:"#f9fafb", color:status === "Complete" ? "#067647" : status === "In Progress" ? "#9a6700" : status === "Incomplete" ? "#b42318" : "#667085", fontSize:11, fontWeight:650 })
  return <div style={{ padding: "16px 0 24px" }}>
    <div style={{ border: "1px solid #d0d5dd", borderRadius: 9, overflowX: "auto", background: "#fff" }}>
      <table style={{ width: "100%", minWidth: 850, borderCollapse: "collapse" }}>
        <thead><tr>
          <th style={{ ...headerStyle, width: "9%" }}>REF</th>
          <th style={{ ...headerStyle, width: "67%" }}>DOCUMENT</th>
          <th style={{ ...headerStyle, width: 170 }}>STATUS</th>
          <th style={{ ...headerStyle, width: 130 }}>CONTROLS</th>
        </tr></thead>
        <tbody>
          {PROPOSAL_DOCUMENTS.map(doc => <React.Fragment key={doc.ref}>
            <tr>
              <td style={cellStyle}>{doc.ref === "F13IH" || doc.ref === "CC6" ? "-" : <a href="#" onClick={event=>event.preventDefault()} style={{ color: "#475467", textDecoration: "underline" }}>{doc.ref}</a>}</td>
              <td style={cellStyle}>
                <span style={{ textDecoration: "underline" }}>{doc.name}</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, marginLeft: 12, verticalAlign: "middle" }}>
                  {doc.panels && <Sun size={16} color="#d49a32" title="Solar panels"/>}
                  {doc.battery && <BatteryCharging size={16} color="#8262a8" title="Battery storage"/>}
                </span>
              </td>
              <td style={cellStyle}>
                {doc.ref === "F13IH" ? <span title="Automatically checked against the contract PDF in Supabase Storage" style={autoStatusStyle(contractStatus)}><span style={{width:7,height:7,borderRadius:"50%",background:contractStatus === "Complete" ? "#12b76a" : contractStatus === "Incomplete" ? "#f04438" : "#98a2b3"}}/>{contractStatus || "Checking…"}</span> : doc.ref === "CC6" ? <span title="Automatically checked against product datasheets in the current deal JSON" style={autoStatusStyle(datasheetCheck?.status)}><span style={{width:7,height:7,borderRadius:"50%",background:datasheetCheck?.status === "Complete" ? "#12b76a" : datasheetCheck?.status === "In Progress" ? "#eaaa08" : datasheetCheck?.status === "Incomplete" ? "#f04438" : "#98a2b3"}}/>{datasheetCheck?.status || "Checking…"}</span> : <select aria-label={doc.ref+" status"} value={statuses[doc.ref] || "Incomplete"} onChange={event=>onStatusChange(doc.ref,event.target.value)} style={statusStyle}>{statusOptions.map(option=><option key={option}>{option}</option>)}</select>}
              </td>
              <td style={cellStyle}>
                <div style={{ display: "flex", gap: 5 }}>
                  <button type="button" disabled title="Document upload will be connected in a later step" style={smallButton}><Upload size={15}/></button>
                  {doc.refresh && <button type="button" disabled title="Document generation will be connected in a later step" style={smallButton}><RefreshCw size={15}/></button>}
                </div>
              </td>
            </tr>
            {doc.ref === "CC6" && <tr>
              <td colSpan={4} style={{ padding:"0 12px 10px 12px", borderBottom:"1px solid #d0d5dd" }}>
                <button type="button" onClick={()=>setExpandedDatasheets(value=>!value)} aria-expanded={expandedDatasheets} style={{ display:"inline-flex", alignItems:"center", gap:7, border:0, background:"transparent", color:"#475467", fontSize:11, fontWeight:600, padding:"3px 0", cursor:"pointer" }}>
                  <span style={{ display:"inline-flex", transform:expandedDatasheets?"rotate(90deg)":"rotate(0deg)", transition:"transform .15s" }}><ChevronRight size={14}/></span>
                  {expandedDatasheets ? "Hide datasheet breakdown" : "Show datasheet breakdown"}
                  {datasheetCheck?.components?.length > 0 && <span style={{ color:"#667085", fontWeight:500 }}>({datasheetCheck.found?.length || 0}/{datasheetCheck.components.length} found)</span>}
                </button>
                {expandedDatasheets && <div style={{ marginTop:8, padding:"10px 12px", border:"1px solid #eaecf0", borderRadius:7, background:"#fcfcfd" }}>
                  {!datasheetCheck || datasheetCheck.loading ? <span style={{fontSize:11,color:"#667085"}}>Checking product datasheets…</span> : datasheetCheck.error ? <span style={{fontSize:11,color:"#b42318"}}>{datasheetCheck.error}</span> : datasheetCheck.components?.length ? <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:8}}>
                    {datasheetCheck.components.map(item=><div key={item.type} style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:10,padding:"8px 10px",background:"#fff",border:"1px solid #eaecf0",borderRadius:6}}>
                      <div style={{minWidth:0}}><div style={{fontSize:11,fontWeight:700,color:"#344054",textTransform:"capitalize"}}>{item.type === "panels" ? "Solar panels" : item.type}</div><div style={{fontSize:11,color:"#667085",marginTop:3,overflowWrap:"anywhere"}}>{item.equipment}</div>{item.product && <div style={{fontSize:10,color:"#98a2b3",marginTop:3}}>Matched: {item.product}</div>}</div>
                      <span style={{flexShrink:0,fontSize:10,fontWeight:700,color:item.found?"#067647":"#b42318"}}>{item.found?"Datasheet found":"Missing"}</span>
                    </div>)}
                  </div> : <span style={{fontSize:11,color:"#667085"}}>{datasheetCheck.message || "No panel, battery or inverter equipment was found in the current JSON."}</span>}
                </div>}
              </td>
            </tr>}
          </React.Fragment>)}
        </tbody>
      </table>
    </div>
  </div>
}

const IN_HOUSE_DOCUMENTS = [
  { ref: "F01", name: "Enquiry Form", applicable: true, panels: true, battery: true, refresh: true },
  { ref: "F02AH", name: "Late Sales Visit Consent Form", applicable: true, panels: true, battery: true, refresh: true },
  { ref: "F02H", name: "Overstay Form", applicable: true, panels: true, battery: true, refresh: true },
  { ref: "F03", name: "Non-Conformity Form", applicable: true, panels: true, battery: true, refresh: true },
  { ref: "F70A", name: "Solar PV & Battery Survey Form", panels: false, battery: true, refresh: true },
  { ref: "F05H", name: "Subcontractor Agreement Form", applicable: true, panels: true, battery: true, refresh: true },
  { ref: "F09", name: "Purchase Order", panels: true, battery: true, refresh: true },
  { ref: "F11", name: "Customer Complaint Form", applicable: true, panels: true, battery: true, refresh: true },
  { ref: "F14", name: "Variation of Contract Form", applicable: true, panels: true, battery: true, refresh: true },
  { ref: "F42", name: "Solar PV & Battery Risk Assessment Example", panels: true, battery: true, refresh: true },
  { ref: "F73", name: "Battery Method Statement Example", panels: false, battery: true, refresh: true },
  { ref: "F45", name: "Solar PV Method Statement Example", panels: true, battery: false, refresh: true },
  { ref: "CC2", name: "Structural Survey Report/Calculations", panels: true, battery: true, refresh: false },
  { ref: "CC18", name: "Project Photographs", panels: true, battery: true, refresh: false },
  { ref: "CC19", name: "Delivery Notes / Material Invoices", panels: true, battery: true, refresh: false },
  { ref: "CCMC", name: "Miscellaneous Contract Documents", panels: true, battery: true, refresh: false },
]

function InHouseTab({ statuses, onStatusChange }) {
  const statusOptions = ["Incomplete", "In Progress", "N/A", "Included elsewhere", "Complete"]
  const headerStyle = { padding: "9px 12px", background: "#fafafa", color: "#667085", fontSize: 10, fontWeight: 750, letterSpacing: 1, textAlign: "left", borderBottom: "1px solid #d0d5dd" }
  const cellStyle = { padding: "10px 12px", borderBottom: "1px solid #d0d5dd", fontSize: 12, color: "#475467", verticalAlign: "middle" }
  const smallButton = { border: 0, borderRadius: 6, background: "#e4e7ec", color: "#667085", width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "not-allowed", opacity: .8 }
  const statusStyle = { width: 156, border: "1px solid #d0d5dd", borderRadius: 5, padding: "8px 8px", color: "#475467", background: "#fff", fontSize: 11 }
  return <div style={{ padding: "16px 0 24px" }}>
    <div style={{ border: "1px solid #d0d5dd", borderRadius: 9, overflowX: "auto", background: "#fff" }}>
      <table style={{ width: "100%", minWidth: 850, borderCollapse: "collapse" }}>
        <thead><tr>
          <th style={{ ...headerStyle, width: "9%" }}>REF</th>
          <th style={{ ...headerStyle, width: "67%" }}>DOCUMENT</th>
          <th style={{ ...headerStyle, width: 170 }}>STATUS</th>
          <th style={{ ...headerStyle, width: 130 }}>CONTROLS</th>
        </tr></thead>
        <tbody>
          {IN_HOUSE_DOCUMENTS.map(doc => <tr key={doc.ref}>
            <td style={cellStyle}><a href="#" onClick={event=>event.preventDefault()} style={{ color: "#475467", textDecoration: "underline" }}>{doc.ref}</a></td>
            <td style={cellStyle}>
              <span style={{ textDecoration: "underline" }}>{doc.name}</span>
              {doc.applicable && <span style={{ marginLeft: 4, color: "#667085", fontStyle: "italic" }}>(if applicable)</span>}
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, marginLeft: 12, verticalAlign: "middle" }}>
                {doc.panels && <Sun size={16} color="#d49a32" title="Solar panels"/>}
                {doc.battery && <BatteryCharging size={16} color="#8262a8" title="Battery storage"/>}
              </span>
            </td>
            <td style={cellStyle}>
              <select aria-label={doc.ref+" status"} value={statuses[doc.ref] || "Incomplete"} onChange={event=>onStatusChange(doc.ref,event.target.value)} style={statusStyle}>
                {statusOptions.map(option=><option key={option}>{option}</option>)}
              </select>
            </td>
            <td style={cellStyle}>
              <div style={{ display: "flex", gap: 5 }}>
                <button type="button" disabled title="Document upload will be connected in a later step" style={smallButton}><Upload size={15}/></button>
                {doc.refresh && <button type="button" disabled title="Document generation will be connected in a later step" style={smallButton}><RefreshCw size={15}/></button>}
              </div>
            </td>
          </tr>)}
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
  { ref: "CC4", name: "Start Up and Shutdown Procedures", panels: true, battery: true },
  { ref: "CC5", name: "Manufacturer Information", panels: true, battery: true, info: true },
  { ref: "CC10", name: "Schematic Diagram(s)", panels: true, battery: true, complete: true, expandable: true },
  { ref: "CC13", name: "Paid Invoice", panels: true, battery: true },
  { ref: "CC14", name: "Building Control Notifications", panels: true, battery: true },
  { ref: "CC21", name: "Electrical Testing Certificates", panels: true, battery: true },
  { ref: "CC15", name: "Design Calculations", panels: true, battery: true },
  { ref: "CC16", name: "Insurance Backed Guarantee", panels: true, battery: true },
  { ref: "CC17", name: "MCS Certificate", panels: true, battery: true, complete: true, expandable: true },
  { ref: "CCMH", name: "Miscellaneous Handover Documents", panels: true, battery: true },
]

const REQUIRED_DOCUMENTS = {
  Proposal: PROPOSAL_DOCUMENTS,
  "In-House": IN_HOUSE_DOCUMENTS,
  Handover: HANDOVER_DOCUMENTS,
}
const DEFAULT_DOCUMENT_STATUSES = {
  Proposal: Object.fromEntries(PROPOSAL_DOCUMENTS.map(doc => [doc.ref, "Incomplete"])),
  "In-House": Object.fromEntries(IN_HOUSE_DOCUMENTS.map(doc => [doc.ref, "Incomplete"])),
  Handover: Object.fromEntries(HANDOVER_DOCUMENTS.map(doc => [doc.ref, doc.complete ? "Complete" : "Incomplete"])),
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
const getOverallCompletion = (project, contractStatus = null, datasheetStatus = null) => {
  const saved = buildDocumentStatuses(project?.easy_mcs_document_status)
  const required = Object.entries(REQUIRED_DOCUMENTS).flatMap(([section, docs]) => docs.map(doc => {
    if (section === "Proposal" && doc.ref === "F13IH") return contractStatus === "Complete"
    if (section === "Proposal" && doc.ref === "CC6") return datasheetStatus === "Complete"
    return saved[section]?.[doc.ref] === "Complete"
  }))
  return { complete: required.filter(Boolean).length, total: required.length }
}
function HandoverTab({ statuses, onStatusChange }) {
  const statusOptions = ["Incomplete", "In Progress", "N/A", "Included elsewhere", "Complete"]
  const [expanded, setExpanded] = useState({})
  const headerStyle = { padding: "9px 12px", background: "#fafafa", color: "#667085", fontSize: 10, fontWeight: 750, letterSpacing: 1, textAlign: "left", borderBottom: "1px solid #d0d5dd" }
  const cellStyle = { padding: "10px 12px", borderBottom: "1px solid #d0d5dd", fontSize: 12, color: "#475467", verticalAlign: "middle" }
  const smallButton = { border: 0, borderRadius: 6, background: "#e4e7ec", color: "#667085", width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "not-allowed", opacity: .8 }
  const statusStyle = { width: 156, border: "1px solid #d0d5dd", borderRadius: 5, padding: "8px 8px", color: "#475467", background: "#fff", fontSize: 11 }
  return <div style={{ padding: "16px 0 24px" }}>
    <div style={{ border: "1px solid #d0d5dd", borderRadius: 9, overflowX: "auto", background: "#fff" }}>
      <table style={{ width: "100%", minWidth: 900, borderCollapse: "collapse" }}>
        <thead><tr>
          <th style={{ ...headerStyle, width: 42 }}></th>
          <th style={{ ...headerStyle, width: "9%" }}>REF</th>
          <th style={{ ...headerStyle, width: "62%" }}>DOCUMENT</th>
          <th style={{ ...headerStyle, width: 170 }}>STATUS</th>
          <th style={{ ...headerStyle, width: 130 }}>CONTROLS</th>
        </tr></thead>
        <tbody>
          {HANDOVER_DOCUMENTS.map(doc => <React.Fragment key={doc.ref}>
            <tr>
              <td style={{ ...cellStyle, textAlign: "center", padding: "8px 4px" }}>
                {doc.expandable && <button type="button" aria-label={"Expand "+doc.ref} onClick={() => setExpanded(current => ({ ...current, [doc.ref]: !current[doc.ref] }))} style={{ border: 0, background: "transparent", padding: 3, color: "#475467", cursor: "pointer" }}><ChevronRight size={16} style={{ transform: expanded[doc.ref] ? "rotate(90deg)" : "none", transition: "transform .15s" }}/></button>}
              </td>
              <td style={cellStyle}><a href="#" onClick={event=>event.preventDefault()} style={{ color: "#475467", textDecoration: doc.expandable ? "underline" : "none" }}>{doc.ref}</a></td>
              <td style={cellStyle}>
                <span style={{ textDecoration: doc.expandable ? "underline" : "none" }}>{doc.name}</span>
                {doc.applicable && <span style={{ marginLeft: 4, color: "#667085", fontStyle: "italic" }}>(if applicable)</span>}
                {doc.info && <Info size={15} style={{ marginLeft: 7, verticalAlign: "middle" }} color="#475467" title="Additional information"/>}
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, marginLeft: 12, verticalAlign: "middle" }}>
                  {doc.panels && <Sun size={16} color="#d49a32" title="Solar panels"/>}
                  {doc.battery && <BatteryCharging size={16} color="#8262a8" title="Battery storage"/>}
                </span>
              </td>
              <td style={cellStyle}>
                <select aria-label={doc.ref+" status"} value={statuses[doc.ref]} onChange={event=>onStatusChange(doc.ref,event.target.value)} style={{ ...statusStyle, color: statuses[doc.ref] === "Complete" ? "#07834f" : "#475467" }}>
                  {statusOptions.map(option=><option key={option}>{option}</option>)}
                </select>
              </td>
              <td style={cellStyle}>
                <div style={{ display: "flex", gap: 5 }}>
                  <button type="button" disabled title="Document upload will be connected in a later step" style={smallButton}><Upload size={15}/></button>
                  {doc.refresh && <button type="button" disabled title="Document generation will be connected in a later step" style={smallButton}><RefreshCw size={15}/></button>}
                  {doc.download && <button type="button" disabled title="Document download will be connected in a later step" style={smallButton}><Download size={15}/></button>}
                </div>
              </td>
            </tr>
            {expanded[doc.ref] && <tr><td colSpan={5} style={{ ...cellStyle, padding: "9px 18px 9px 58px", background: "#fafafa", color: "#98a2b3", fontSize: 11 }}>Document details will be available when file management is connected.</td></tr>}
          </React.Fragment>)}
        </tbody>
      </table>
    </div>
  </div>
}

function ProjectWorkspace({ project, onBack, onOpenDeal, onProjectUpdate }) {
  const [activeTab, setActiveTab] = useState("Proposal")
  const [documentStatuses, setDocumentStatuses] = useState(() => buildDocumentStatuses(project.easy_mcs_document_status))
  const [statusSaveError, setStatusSaveError] = useState("")
  const [contractFileStatus, setContractFileStatus] = useState(null)
  const [datasheetCheck, setDatasheetCheck] = useState({ loading:true, status:null, components:[], found:[] })
  useEffect(() => {
    let active = true
    const checkContract = async () => {
      setContractFileStatus(null)
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        const token = sessionData?.session?.access_token
        if (!token) throw new Error("Please sign in again.")
        const response = await fetch("/api/easy-mcs/check-contract", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({ deal_id: project.id })
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.error || "Unable to check contract file.")
        if (active) setContractFileStatus(result.exists ? "Complete" : "Incomplete")
      } catch (error) {
        console.error("Easy MCS contract check failed:", error)
        if (active) setContractFileStatus("Check Failed")
      }
    }
    checkContract()
    return () => { active = false }
  }, [project.id])
  useEffect(() => {
    let active = true
    const checkDatasheets = async () => {
      setDatasheetCheck({ loading:true, status:null, components:[], found:[] })
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        const token = sessionData?.session?.access_token
        if (!token) throw new Error("Please sign in again.")
        const response = await fetch("/api/easy-mcs/check-product-datasheets", {
          method:"POST",
          headers:{ "Content-Type":"application/json", Authorization:"Bearer "+token },
          body:JSON.stringify({ deal_id:project.id })
        })
        const result = await response.json().catch(()=>({}))
        if (!response.ok) throw new Error(result.error || "Unable to check product datasheets.")
        if (active) setDatasheetCheck({ ...result, loading:false, error:null })
      } catch(error) {
        console.error("Easy MCS datasheet check failed:", error)
        if (active) setDatasheetCheck({ loading:false, status:"Check Failed", components:[], found:[], error:error.message || "Unable to check product datasheets." })
      }
    }
    checkDatasheets()
    return () => { active = false }
  }, [project.id])
  const updateDocumentStatus = async (section, ref, status) => {
    const previous = documentStatuses
    const nextStatuses = { ...previous, [section]: { ...previous[section], [ref]: status } }
    setDocumentStatuses(nextStatuses)
    setStatusSaveError("")
    const { error } = await supabase.from("deals").update({ easy_mcs_document_status: nextStatuses }).eq("id", project.id)
    if (error) {
      setStatusSaveError("Unable to save document status. Please try again.")
      setDocumentStatuses(previous)
      return
    }
    onProjectUpdate?.(project.id, nextStatuses)
  }
  const getProgress = section => {
    if (section === "Files") return { count: 0 }
    const docs = REQUIRED_DOCUMENTS[section] || []
    const statuses = documentStatuses[section] || {}
    const complete = docs.filter(doc => {
      if (section === "Proposal" && doc.ref === "F13IH") return contractFileStatus === "Complete"
      if (section === "Proposal" && doc.ref === "CC6") return datasheetCheck.status === "Complete"
      return statuses[doc.ref] === "Complete"
    }).length
    return { complete, total: docs.length }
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

      <div style={{ display: "grid", gridTemplateColumns: "minmax(280px, .85fr) minmax(420px, 1.65fr)", gap: 0, alignItems: "stretch" }}>
        <div style={{ padding: "0 28px 12px 0", borderRight: "1px solid #e6e7e9" }}>
          <div style={labelStyle}>Customer Details</div>
          <div style={valueStyle}>
            <div>{project.customer_name || "Customer name not recorded"}</div>
            <div style={{ marginTop: 3 }}>{[project.address, project.city, project.county, project.postcode].filter(Boolean).join(", ") || "Address not recorded"}</div>
            {(customerEmail || customerPhone) && <div style={{ marginTop: 13, display: "grid", gap: 3 }}>
              {customerEmail && <div>{customerEmail}</div>}
              {customerPhone && <div>{customerPhone}</div>}
            </div>}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 18, marginTop: 22 }}>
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

        <div style={{ padding: "0 0 12px 28px" }}>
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
          {tab}<span style={pillStyle}>{isFilesTab ? progress.count : `${progress.complete}/${progress.total}`}</span>
        </button>
      })}
    </nav>

    {statusSaveError && <div role="alert" style={{ margin: "12px 0", padding: "9px 12px", borderRadius: 6, background: "#fef3f2", color: "#b42318", fontSize: 12 }}>{statusSaveError}</div>}
    {activeTab === "Proposal" ? <ProposalTab statuses={documentStatuses.Proposal} onStatusChange={(ref,status)=>updateDocumentStatus("Proposal",ref,status)} contractStatus={contractFileStatus} datasheetCheck={datasheetCheck}/> : activeTab === "In-House" ? <InHouseTab statuses={documentStatuses["In-House"]} onStatusChange={(ref,status)=>updateDocumentStatus("In-House",ref,status)}/> : activeTab === "Handover" ? <HandoverTab statuses={documentStatuses.Handover} onStatusChange={(ref,status)=>updateDocumentStatus("Handover",ref,status)}/> : <div style={{ padding: "36px 8px", minHeight: 300 }}>
      <h2 style={{ margin: "0 0 8px", color: "#4b5563", fontSize: 22 }}>{activeTab}</h2>
      <p style={{ color: "#89919b", fontSize: 13 }}>This section will be built next. The project details layout is in place.</p>
    </div>}
  </section>
}

export default function EasyMCS({ onSelectDeal }) {
  const [projects, setProjects] = useState([])
  const [selectedProject, setSelectedProject] = useState(null)
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState("")
  const [overviewContractStatuses, setOverviewContractStatuses] = useState({})
  const [overviewDatasheetStatuses, setOverviewDatasheetStatuses] = useState({})

  const loadProjects = useCallback(async () => {
    if (!supabase) { setError("Supabase is not configured."); setLoading(false); return }
    setLoading(true)
    setError("")
    try {
      const all = []
      for (let offset = 0; ; offset += 1000) {
        const { data, error: queryError } = await supabase
          .from("deals")
          .select("*")
          .order("sale_date", { ascending: false })
          .range(offset, offset + 999)
        if (queryError) throw queryError
        all.push(...(data || []))
        if (!data || data.length < 1000) break
      }
      setProjects(all.filter(deal => isSolar(deal) && Boolean(deal.sale_date) && !isCancelled(deal)))
    } catch (err) {
      console.error("Unable to load Easy MCS projects:", err)
      setError(err?.message || "Unable to load projects.")
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { loadProjects() }, [loadProjects])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return projects
    return projects.filter(project => [
      project.contract_number, project.customer_name, project.address, project.postcode,
      project.product, project.salesperson_name
    ].some(value => String(value || "").toLowerCase().includes(term)))
  }, [projects, search])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const visibleProjectIds = visible.map(project => project.id).join(",")
  useEffect(() => {
    let active = true
    const checkVisibleContracts = async () => {
      if (!visibleProjectIds || !supabase) return
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        const token = sessionData?.session?.access_token
        if (!token) return
        const visibleProjects = projects.filter(project => visibleProjectIds.split(",").includes(String(project.id)))
        const results = await Promise.all(visibleProjects.map(async project => {
          try {
            const response = await fetch("/api/easy-mcs/check-contract", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
              body: JSON.stringify({ deal_id: project.id })
            })
            if (!response.ok) return [project.id, "Check Failed"]
            const result = await response.json()
            return [project.id, result.exists ? "Complete" : "Incomplete"]
          } catch {
            return [project.id, "Check Failed"]
          }
        }))
        const datasheetResults = await Promise.all(visibleProjects.map(async project => {
          try {
            const response = await fetch("/api/easy-mcs/check-product-datasheets", {
              method:"POST",
              headers:{ "Content-Type":"application/json", Authorization:"Bearer "+token },
              body:JSON.stringify({ deal_id:project.id })
            })
            if (!response.ok) return [project.id, "Check Failed"]
            const result = await response.json()
            return [project.id, result.status || "Check Failed"]
          } catch { return [project.id, "Check Failed"] }
        }))
        if (active) {
          setOverviewContractStatuses(current => ({ ...current, ...Object.fromEntries(results) }))
          setOverviewDatasheetStatuses(current => ({ ...current, ...Object.fromEntries(datasheetResults) }))
        }
      } catch (checkError) {
        console.error("Easy MCS overview contract checks failed:", checkError)
      }
    }
    checkVisibleContracts()
    return () => { active = false }
  }, [visibleProjectIds, projects, loading, refreshing])

  useEffect(() => { if (page > pageCount - 1) setPage(Math.max(0, pageCount - 1)) }, [page, pageCount])

  if (selectedProject) {
    return <ProjectWorkspace
      project={selectedProject}
      onBack={() => setSelectedProject(null)}
      onOpenDeal={() => onSelectDeal?.(selectedProject)}
      onProjectUpdate={(id, statuses) => {
        setProjects(current => current.map(item => item.id === id ? { ...item, easy_mcs_document_status: statuses } : item))
        setSelectedProject(current => current?.id === id ? { ...current, easy_mcs_document_status: statuses } : current)
      }}
    />
  }

  return <section style={{ padding: "4px 0 24px", color: "#263445" }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, marginBottom: 24, flexWrap: "wrap" }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 25, fontWeight: 750, color: "#263c62" }}>Easy MCS</h1>
        <p style={{ margin: "5px 0 0", color: "#7b8794", fontSize: 13 }}>Solar projects and MCS workflow</p>
      </div>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
        <button type="button" style={buttonStyle} disabled title="Templates will be added in a later step"><FileText size={15}/> Templates</button>
        <button type="button" style={buttonStyle} disabled title="Document Bank will be added in a later step"><FolderOpen size={15}/> Document Bank</button>
        <button type="button" style={{ ...buttonStyle, background: "#059669", color: "#fff", borderColor: "#059669", opacity: .65, cursor: "not-allowed" }} disabled title="We'll define project creation from an existing CRM deal next"><Plus size={15}/> New Project</button>
      </div>
    </div>

    <div style={{ position: "relative", marginBottom: 24 }}>
      <Search size={16} style={{ position: "absolute", left: 14, top: 14, color: "#667085" }}/>
      <input value={search} onChange={event => { setSearch(event.target.value); setPage(0) }} placeholder="Search projects by reference, customer, address or technology..." style={{ width: "100%", boxSizing: "border-box", height: 46, border: "1px solid #d0d5dd", borderRadius: 8, padding: "0 14px 0 39px", fontSize: 13, outlineColor: "#0d9b69", background: "#fff" }}/>
    </div>

    {error && <div style={{ padding: 13, borderRadius: 8, background: "#fff1f0", color: "#b42318", marginBottom: 16, fontSize: 13 }}>{error}</div>}
    <div style={{ border: "1px solid #d0d5dd", borderRadius: 9, overflow: "hidden", background: "#fff" }}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(105px, .8fr) minmax(160px, 1.5fr) minmax(190px, 2fr) minmax(100px, .65fr) minmax(105px, .7fr) minmax(115px, .8fr) 76px", gap: 12, padding: "11px 14px", background: "#fafafa", borderBottom: "1px solid #d0d5dd", color: "#667085", fontSize: 10, fontWeight: 750, letterSpacing: 1 }}>
        <span>REFERENCE</span><span>CUSTOMER</span><span>ADDRESS</span><span>STATE</span><span>COMPLETION</span><span>CREATED</span><span>TECH</span>
      </div>
      {loading ? <div style={{ padding: 38, textAlign: "center", color: "#667085", fontSize: 13 }}>Loading solar projects...</div>
      : visible.length === 0 ? <div style={{ padding: 38, textAlign: "center", color: "#667085", fontSize: 13 }}>No solar projects found.</div>
      : visible.map(project => <button key={project.id} type="button" onClick={() => setSelectedProject(project)} style={{ width: "100%", textAlign: "left", display: "grid", gridTemplateColumns: "minmax(105px, .8fr) minmax(160px, 1.5fr) minmax(190px, 2fr) minmax(100px, .65fr) minmax(105px, .7fr) minmax(115px, .8fr) 76px", gap: 12, alignItems: "center", padding: "12px 14px", border: 0, borderBottom: "1px solid #e4e7ec", background: "#fff", color: "#344054", fontSize: 13, cursor: "pointer" }}>
        <strong style={{ fontWeight: 600 }}>{project.contract_number || project.pipedrive_deal_id || "—"}</strong>
        <span>{project.customer_name || "Unnamed customer"}</span>
        <span>{[project.address, project.postcode].filter(Boolean).join(", ") || "—"}</span>
        <span>In Progress</span>
        {(() => { const progress = getOverallCompletion(project, overviewContractStatuses[project.id], overviewDatasheetStatuses[project.id]); const done = progress.complete === progress.total; const started = progress.complete > 0; return <span><span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 48, padding: "4px 8px", borderRadius: 999, background: done ? "#dcfae6" : started ? "#fef0c7" : "#eef0f3", color: done ? "#067647" : started ? "#9a6700" : "#667085", fontSize: 11, fontWeight: 750 }}>{progress.complete}/{progress.total}</span></span> })()}
        <span>{dateLabel(project.created_at || project.sale_date)}</span>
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
