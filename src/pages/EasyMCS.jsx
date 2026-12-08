import React, { useCallback, useEffect, useMemo, useState } from "react"
import { Search, RefreshCw, Sun, BatteryCharging, ChevronLeft, ChevronRight, FileText, FolderOpen, Plus } from "lucide-react"
import { supabase } from "../lib/supabase"

const PAGE_SIZE = 10
const isSolar = deal => /solar|photovoltaic|\bpv\b/i.test(String(deal.product || "") + " " + String(deal.pipedrive_data?.product || ""))
const isCancelled = deal => /customer\s+cancelled|decline|cancelled/i.test(String(deal.status || "") + " " + String(deal.pipedrive_stage || "") + " " + String(deal.pipedrive_data?.status || "") + " " + String(deal.pipedrive_data?.stage || ""))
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

function ProjectWorkspace({ project, onBack, onOpenDeal }) {
  const technology = getTechnology(project)
  const sections = [
    { title: "Customer & Property", description: "Customer details, installation address and property information", icon: "user-round" },
    { title: "System Design", description: "Panels, inverter, battery, roof arrays and system performance", icon: "sun" },
    { title: "Technical Survey", description: "Roof, electrical, access and installation suitability", icon: "clipboard-check" },
    { title: "DNO Applications", description: "Application type, provider, reference and approval documents", icon: "zap" },
    { title: "Installation", description: "Installation planning, installer details, photographs and checks", icon: "calendar-check" },
    { title: "Commissioning", description: "Electrical testing, commissioning results and installer sign-off", icon: "activity" },
    { title: "MCS Documentation", description: "Handover pack, declarations, certificates and compliance evidence", icon: "folder-open" },
  ]
  const techLabel = !technology.hasJson
    ? "System information unavailable"
    : [technology.hasPanels && "Solar panels", technology.hasBattery && "Battery"].filter(Boolean).join(" + ") || "Technology not specified"

  return <section style={{ color: "#263445", padding: "4px 0 28px" }}>
    <button type="button" onClick={onBack} style={{ ...buttonStyle, marginBottom: 20, background: "transparent" }}>
      <ChevronLeft size={16}/> Back to Projects
    </button>

    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", marginBottom: 22 }}>
      <div>
        <div style={{ color: "#667085", fontSize: 12, fontWeight: 650, letterSpacing: .8, marginBottom: 6 }}>EASY MCS PROJECT</div>
        <h1 style={{ margin: 0, color: "#263c62", fontSize: 27, fontWeight: 750 }}>{project.contract_number || project.pipedrive_deal_id || "Project"}</h1>
        <div style={{ marginTop: 7, fontSize: 17, fontWeight: 650 }}>{project.customer_name || "Unnamed customer"}</div>
        <div style={{ marginTop: 4, color: "#667085", fontSize: 13 }}>{[project.address, project.postcode].filter(Boolean).join(", ") || "Address not recorded"}</div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ borderRadius: 20, padding: "6px 11px", background: "#ecfdf3", color: "#027a48", fontSize: 12, fontWeight: 650 }}>In Progress</span>
        <button type="button" onClick={onOpenDeal} style={buttonStyle}>Open CRM Deal <ChevronRight size={15}/></button>
      </div>
    </div>

    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12, marginBottom: 22 }}>
      <div style={{ border: "1px solid #e4e7ec", borderRadius: 10, background: "#fff", padding: 16 }}>
        <div style={{ color: "#667085", fontSize: 11, fontWeight: 700, letterSpacing: .7 }}>TECHNOLOGY</div>
        <div style={{ display: "flex", alignItems: "center", gap: 9, marginTop: 12 }}>
          {technology.hasPanels && <Sun size={19} color="#d49a32" title="Solar panels"/>}
          {technology.hasBattery && <BatteryCharging size={19} color="#8262a8" title="Battery"/>}
          {!technology.hasPanels && !technology.hasBattery && <span style={{ color: "#98a2b3", fontSize: 13 }}>—</span>}
          <span style={{ fontSize: 13, fontWeight: 600 }}>{techLabel}</span>
        </div>
      </div>
      <div style={{ border: "1px solid #e4e7ec", borderRadius: 10, background: "#fff", padding: 16 }}>
        <div style={{ color: "#667085", fontSize: 11, fontWeight: 700, letterSpacing: .7 }}>DATE SOLD</div>
        <div style={{ marginTop: 12, fontSize: 17, fontWeight: 650 }}>{dateLabel(project.sale_date)}</div>
      </div>
      <div style={{ border: "1px solid #e4e7ec", borderRadius: 10, background: "#fff", padding: 16 }}>
        <div style={{ color: "#667085", fontSize: 11, fontWeight: 700, letterSpacing: .7 }}>SALES PERSON</div>
        <div style={{ marginTop: 12, fontSize: 15, fontWeight: 650 }}>{project.salesperson_name || project.salesperson || "Not recorded"}</div>
      </div>
    </div>

    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, margin: "26px 0 12px" }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 18, color: "#263c62" }}>Project sections</h2>
        <p style={{ margin: "4px 0 0", color: "#667085", fontSize: 12 }}>The job workspace is being built section by section.</p>
      </div>
      <span style={{ fontSize: 11, color: "#667085" }}>7 sections</span>
    </div>

    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
      {sections.map((section, index) => <div key={section.title} style={{ display: "flex", gap: 13, alignItems: "flex-start", border: "1px solid #e4e7ec", borderRadius: 10, background: "#fff", padding: 16 }}>
        <div style={{ width: 36, height: 36, flex: "0 0 36px", borderRadius: 9, background: "#f2f4f7", display: "grid", placeItems: "center", color: "#475467", fontSize: 13, fontWeight: 700 }}>{index + 1}</div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: "#344054" }}>{section.title}</div>
          <div style={{ marginTop: 5, color: "#667085", fontSize: 12, lineHeight: 1.5 }}>{section.description}</div>
          <div style={{ marginTop: 11, fontSize: 11, color: "#98a2b3", fontWeight: 600 }}>Not configured yet</div>
        </div>
        <ChevronRight size={17} color="#98a2b3"/>
      </div>)}
    </div>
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
      setProjects(all.filter(deal => isSolar(deal) && !isCancelled(deal)))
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
  useEffect(() => { if (page > pageCount - 1) setPage(Math.max(0, pageCount - 1)) }, [page, pageCount])

  if (selectedProject) {
    return <ProjectWorkspace
      project={selectedProject}
      onBack={() => setSelectedProject(null)}
      onOpenDeal={() => onSelectDeal?.(selectedProject)}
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
      <div style={{ display: "grid", gridTemplateColumns: "minmax(105px, .8fr) minmax(160px, 1.5fr) minmax(190px, 2fr) minmax(110px, .7fr) minmax(115px, .8fr) 76px", gap: 12, padding: "11px 14px", background: "#fafafa", borderBottom: "1px solid #d0d5dd", color: "#667085", fontSize: 10, fontWeight: 750, letterSpacing: 1 }}>
        <span>REFERENCE</span><span>CUSTOMER</span><span>ADDRESS</span><span>STATE</span><span>CREATED</span><span>TECH</span>
      </div>
      {loading ? <div style={{ padding: 38, textAlign: "center", color: "#667085", fontSize: 13 }}>Loading solar projects...</div>
      : visible.length === 0 ? <div style={{ padding: 38, textAlign: "center", color: "#667085", fontSize: 13 }}>No solar projects found.</div>
      : visible.map(project => <button key={project.id} type="button" onClick={() => setSelectedProject(project)} style={{ width: "100%", textAlign: "left", display: "grid", gridTemplateColumns: "minmax(105px, .8fr) minmax(160px, 1.5fr) minmax(190px, 2fr) minmax(110px, .7fr) minmax(115px, .8fr) 76px", gap: 12, alignItems: "center", padding: "12px 14px", border: 0, borderBottom: "1px solid #e4e7ec", background: "#fff", color: "#344054", fontSize: 13, cursor: "pointer" }}>
        <strong style={{ fontWeight: 600 }}>{project.contract_number || project.pipedrive_deal_id || "—"}</strong>
        <span>{project.customer_name || "Unnamed customer"}</span>
        <span>{[project.address, project.postcode].filter(Boolean).join(", ") || "—"}</span>
        <span>In Progress</span>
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
