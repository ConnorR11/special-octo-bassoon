import React, { useCallback, useEffect, useMemo, useState } from "react"
import { Search, RefreshCw, FileText, Sun, Zap, ChevronLeft, ChevronRight } from "lucide-react"
import { supabase } from "../lib/supabase"
import { downloadG98Form } from "./MissingMPAN"

const PAGE_SIZE = 30
const OPEN_STATUSES = ["Draft", "Submitted", "More Information Required"]
const COMPLETE_STATUSES = ["Approved", "Rejected"]
const inputStyle = { padding:"10px 12px",border:"1px solid #d9e1e9",borderRadius:8,fontSize:13,background:"#fff",width:"100%",boxSizing:"border-box" }
const buttonStyle = { border:0,borderRadius:8,padding:"9px 12px",fontWeight:650,fontSize:12,cursor:"pointer",display:"inline-flex",alignItems:"center",gap:7 }
const cardStyle = { background:"#fff",border:"1px solid #e5eaf0",borderRadius:12,overflow:"hidden" }
const dateLabel = value => value ? new Date(value).toLocaleDateString("en-GB") : "—"
const clean = value => String(value || "").trim()
const isSsenNorthScotland = value => clean(value).toLowerCase() === "scottish and southern electricity networks - north scotland"
const SSEN_CUSTOMER_DIRECT = "SSEN - Customer Direct"
const missingApplicationFields = row => [
  ["Application type", row.application_type], ["DNO provider", row.dno_provider || row.deals?.dno_provider],
  ["Import MPAN", row.import_mpan || row.deals?.mpan], ["DNO reference", row.dno_reference],
  ["Submission method", row.submission_method], ["Submitted by", row.submitted_by],
  ["Submitted date", row.submitted_at], ["Export MPAN", row.export_mpan],
  ["Export MPAN received", row.export_mpan_received_at]
].filter(([, value]) => !clean(value)).map(([label]) => label)
const pieSlicePath = (cx,cy,r,startAngle,endAngle) => {
  const point = angle => ({x:cx+r*Math.cos(angle),y:cy+r*Math.sin(angle)})
  const start=point(startAngle), end=point(endAngle)
  const largeArc=endAngle-startAngle>Math.PI?1:0
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 1 ${end.x} ${end.y} Z`
}

export default function DNOApplications({ onSelectDeal }) {
  const [tab,setTab] = useState("open")
  const [openRows,setOpenRows] = useState([])
  const [completeRows,setCompleteRows] = useState([])
  const [approvedMissingRows,setApprovedMissingRows] = useState([])
  const [missingRows,setMissingRows] = useState([])
  const [saving,setSaving] = useState({})
  const [editingApplication,setEditingApplication] = useState(null)
  const [creatingDeal,setCreatingDeal] = useState(null)
  const [applicationForm,setApplicationForm] = useState({})
  const [savingApplication,setSavingApplication] = useState(false)
  const [profiles,setProfiles] = useState([])
  const [decisionStats,setDecisionStats] = useState([])
  const [dnoSupplierStats,setDnoSupplierStats] = useState([])
  const [submittedByStats,setSubmittedByStats] = useState([])
  const [turnaroundPeriodStats,setTurnaroundPeriodStats] = useState({ytd:{G98:null,G99:null},last4Weeks:{G98:null,G99:null},lastWeek:{G98:null,G99:null}})
  const [openSearch,setOpenSearch] = useState("")
  const [openStatusFilter,setOpenStatusFilter] = useState("All statuses")
  const [completeSearch,setCompleteSearch] = useState("")
  const [missingSearch,setMissingSearch] = useState("")
  const [includeCompletedDeals,setIncludeCompletedDeals] = useState(false)
  const [includeInstallationStartDeals,setIncludeInstallationStartDeals] = useState(false)
  const [openPage,setOpenPage] = useState(0)
  const [completePage,setCompletePage] = useState(0)
  const [missingPage,setMissingPage] = useState(0)
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState("")
  const [refreshKey,setRefreshKey] = useState(0)

  const load = useCallback(async () => {
    if (!supabase) return
    setLoading(true); setError("")
    try {
      const [appsResult, solarResult, profilesResult] = await Promise.all([
        supabase.from("dno_applications")
          .select("id,deal_id,application_type,dno_provider,import_mpan,export_mpan,submitted_at,submission_method,submitted_by,dno_reference,status,export_mpan_received_at,created_at,updated_at")
          .order("updated_at",{ascending:false})
          .limit(5000),
        supabase.from("deals")
          .select("id,contract_number,customer_name,phone,email,address,postcode,product,pipedrive_stage,sale_date,mpan,dno_provider,dno_application_type,net_value,installation_completion_date,installation_start_date,current_epvs_calculation")
          .ilike("product","%solar%")
          .gte("sale_date","2025-01-01")
          .order("sale_date",{ascending:false})
          .limit(5000),
        supabase.from("profiles").select("id,full_name,display_name").eq("active",true).order("full_name")
      ])
      if (appsResult.error) throw appsResult.error
      if (solarResult.error) throw solarResult.error
      if (profilesResult.error) throw profilesResult.error
      setProfiles(profilesResult.data || [])
      const allAppRows = appsResult.data || []
      const solarDeals = solarResult.data || []
      const monthlyGroups = new Map()
      allAppRows.forEach(row => {
        if (!row.submitted_at || !row.export_mpan_received_at || !["G98","G99"].includes(row.application_type)) return
        const submitted = new Date(String(row.submitted_at).slice(0,10) + "T00:00:00Z")
        const decided = new Date(String(row.export_mpan_received_at).slice(0,10) + "T00:00:00Z")
        const days = (decided.getTime() - submitted.getTime()) / 86400000
        if (!Number.isFinite(days) || days < 0) return
        const month = String(row.submitted_at).slice(0,7)
        const method = String(row.submission_method || "").trim() || "Not specified"
        const key = month + "||" + method + "||" + row.application_type
        if (!monthlyGroups.has(key)) monthlyGroups.set(key,{month,method,type:row.application_type,total:0,count:0})
        const group = monthlyGroups.get(key)
        group.total += days
        group.count += 1
      })
      setDecisionStats([...monthlyGroups.values()].map(group=>({...group,average:group.total/group.count})).sort((a,b)=>a.month.localeCompare(b.month) || a.method.localeCompare(b.method) || a.type.localeCompare(b.type)))
      const now = new Date()
      const startOfYear = new Date(now.getFullYear(),0,1)
      const fourWeeksAgo = new Date(now.getTime()-28*86400000)
      const oneWeekAgo = new Date(now.getTime()-7*86400000)
      const periods = {
        ytd:{start:startOfYear,groups:{G98:{total:0,count:0},G99:{total:0,count:0}}},
        last4Weeks:{start:fourWeeksAgo,groups:{G98:{total:0,count:0},G99:{total:0,count:0}}},
        lastWeek:{start:oneWeekAgo,groups:{G98:{total:0,count:0},G99:{total:0,count:0}}}
      }
      allAppRows.forEach(row => {
        if (!row.submitted_at || !row.export_mpan_received_at || !periods.ytd.groups[row.application_type]) return
        const submitted = new Date(String(row.submitted_at).slice(0,10)+"T00:00:00Z")
        const received = new Date(String(row.export_mpan_received_at).slice(0,10)+"T00:00:00Z")
        const days = (received.getTime()-submitted.getTime())/86400000
        if (!Number.isFinite(days)||days<0||received>now) return
        Object.values(periods).forEach(period=>{
          if(received>=period.start){
            period.groups[row.application_type].total+=days
            period.groups[row.application_type].count+=1
          }
        })
      })
      setTurnaroundPeriodStats(Object.fromEntries(Object.entries(periods).map(([key,period])=>[key,Object.fromEntries(Object.entries(period.groups).map(([type,group])=>[type,group.count?{average:group.total/group.count,count:group.count}:null]))])))
      const supplierGroups = new Map()
      allAppRows.forEach(row => {
        if (!row.submitted_at || !row.export_mpan_received_at) return
        const submitted = new Date(String(row.submitted_at).slice(0,10) + "T00:00:00Z")
        const received = new Date(String(row.export_mpan_received_at).slice(0,10) + "T00:00:00Z")
        const days = (received.getTime() - submitted.getTime()) / 86400000
        if (!Number.isFinite(days) || days < 0) return
        const supplier = String(row.dno_provider || "").trim() || "Not specified"
        if (!supplierGroups.has(supplier)) supplierGroups.set(supplier,{supplier,totalDays:0,count:0})
        const group = supplierGroups.get(supplier)
        group.totalDays += days
        group.count += 1
      })
      setDnoSupplierStats([...supplierGroups.values()].map(group=>({...group,average:group.totalDays/group.count})).sort((a,b)=>b.count-a.count))
      const profileNames = new Map((profilesResult.data || []).map(profile=>[String(profile.id),String(profile.full_name || profile.display_name || "Unnamed user")]))
      const submittedByGroups = new Map()
      allAppRows.forEach(row => {
        if (!row.submitted_at || !row.export_mpan_received_at || !["G98","G99"].includes(row.application_type)) return
        const submitted = new Date(String(row.submitted_at).slice(0,10) + "T00:00:00Z")
        const received = new Date(String(row.export_mpan_received_at).slice(0,10) + "T00:00:00Z")
        const days = (received.getTime() - submitted.getTime()) / 86400000
        if (!Number.isFinite(days) || days < 0) return
        const id = row.submitted_by ? String(row.submitted_by) : "unassigned"
        const name = row.submitted_by ? (profileNames.get(id) || "Unknown user") : "Not assigned"
        if (!submittedByGroups.has(id)) submittedByGroups.set(id,{id,name,totalDays:0,count:0,types:{G98:{totalDays:0,count:0},G99:{totalDays:0,count:0}}})
        const group = submittedByGroups.get(id)
        group.totalDays += days
        group.count += 1
        group.types[row.application_type].totalDays += days
        group.types[row.application_type].count += 1
      })
      setSubmittedByStats([...submittedByGroups.values()].map(group=>({...group,average:group.totalDays/group.count,types:Object.fromEntries(Object.entries(group.types).map(([type,value])=>[type,{...value,average:value.count?value.totalDays/value.count:null}]))})).sort((a,b)=>b.count-a.count))
      const dealIds = [...new Set(allAppRows.map(row=>row.deal_id).filter(Boolean))]
      let linkedDeals = []
      if (dealIds.length) {
        const { data, error: dealsError } = await supabase.from("deals")
          .select("id,contract_number,customer_name,address,postcode,product,pipedrive_stage,sale_date,mpan,dno_provider,dno_application_type,net_value")
          .in("id",dealIds)
        if (dealsError) throw dealsError
        linkedDeals = data || []
      }
      const dealsById = new Map([...solarDeals,...linkedDeals].map(deal=>[deal.id,deal]))
      const appRows = allAppRows
        .map(row=>({...row,deals:dealsById.get(row.deal_id)||null}))
      const appliedDealIds = new Set(allAppRows.map(row=>row.deal_id))
      setOpenRows(appRows.filter(row=>OPEN_STATUSES.includes(row.status)))
      setCompleteRows(appRows.filter(row=>COMPLETE_STATUSES.includes(row.status) && missingApplicationFields(row).length === 0))
      setApprovedMissingRows(appRows.filter(row=>row.status === "Approved" && missingApplicationFields(row).length > 0))
      setMissingRows(solarDeals.filter(deal => {
        const stage = String(deal.pipedrive_stage || "").trim().toLowerCase()
        return Number(deal.net_value || 0) > 0
          && !appliedDealIds.has(deal.id)
          && !["customer cancelled","decline"].includes(stage)
      }))
      setOpenPage(0); setCompletePage(0); setMissingPage(0)
    } catch (e) {
      setError(e.message || "Unable to load DNO applications.")
      setOpenRows([]); setCompleteRows([]); setApprovedMissingRows([]); setMissingRows([])
    } finally { setLoading(false) }
  },[refreshKey])

  useEffect(()=>{load()},[load])

  const filteredOpen = useMemo(()=>{
    const term=openSearch.trim().toLowerCase()
    return openRows.filter(row=>{
      const d=row.deals || {}
      const matchesSearch = !term || [d.customer_name,d.postcode,d.contract_number,row.dno_reference,row.dno_provider,row.application_type,row.status].some(v=>clean(v).toLowerCase().includes(term))
      const matchesStatus = openStatusFilter === "All statuses" || row.status === openStatusFilter
      return matchesSearch && matchesStatus
    }).sort((a,b)=>{
      if(!a.submitted_at && !b.submitted_at) return 0
      if(!a.submitted_at) return 1
      if(!b.submitted_at) return -1
      return new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime()
    })
  },[openRows,openSearch,openStatusFilter])

  const filteredComplete = useMemo(()=>{
    const term=completeSearch.trim().toLowerCase()
    if(!term) return completeRows
    return completeRows.filter(row=>{
      const d=row.deals || {}
      return [d.customer_name,d.postcode,d.contract_number,row.dno_reference,row.dno_provider,row.application_type,row.status].some(v=>clean(v).toLowerCase().includes(term))
    })
  },[completeRows,completeSearch])

  const filteredMissing = useMemo(()=>{
    let eligible = missingRows
    if(includeCompletedDeals) eligible = eligible.filter(d=>!!d.installation_completion_date)
    if(includeInstallationStartDeals) eligible = eligible.filter(d=>!!d.installation_start_date)
    const term=missingSearch.trim().toLowerCase()
    return eligible.filter(d=>!term || [d.customer_name,d.postcode,d.contract_number,d.dno_provider,d.pipedrive_stage,d.mpan].some(v=>clean(v).toLowerCase().includes(term)))
      .sort((a,b)=>{
        if(!a.sale_date && !b.sale_date) return 0
        if(!a.sale_date) return 1
        if(!b.sale_date) return -1
        return new Date(b.sale_date).getTime() - new Date(a.sale_date).getTime()
      })
  },[missingRows,missingSearch,includeCompletedDeals,includeInstallationStartDeals])

  const filteredApprovedMissing = useMemo(()=>{
    const term=completeSearch.trim().toLowerCase()
    return approvedMissingRows.filter(row=>{
      const d=row.deals || {}
      return !term || [d.customer_name,d.postcode,d.contract_number,row.dno_reference,row.dno_provider,row.application_type,...missingApplicationFields(row)].some(v=>clean(v).toLowerCase().includes(term))
    })
  },[approvedMissingRows,completeSearch])

  const currentRows = tab==="open" ? filteredOpen : tab==="complete" ? filteredComplete : tab==="approvedMissing" ? filteredApprovedMissing : filteredMissing
  const currentPage = tab==="open" ? openPage : tab==="complete" ? completePage : missingPage
  const setCurrentPage = tab==="open" ? setOpenPage : tab==="complete" || tab==="approvedMissing" ? setCompletePage : setMissingPage
  const totalPages = Math.max(1,Math.ceil(currentRows.length/PAGE_SIZE))
  const visibleRows = currentRows.slice(currentPage*PAGE_SIZE,(currentPage+1)*PAGE_SIZE)

  const saveApplicationType = async (dealId, value) => {
    const key = `${dealId}:dno_application_type`
    setSaving(current => ({ ...current, [key]: true }))
    try {
      const { error: updateError } = await supabase.from("deals")
        .update({ dno_application_type: value || null, updated_at: new Date().toISOString() })
        .eq("id", dealId)
      if (updateError) throw updateError
      setMissingRows(current => current.map(row => row.id === dealId ? { ...row, dno_application_type: value || null } : row))
    } catch (e) {
      setError(e.message || "Unable to save DNO application type.")
    } finally {
      setSaving(current => ({ ...current, [key]: false }))
    }
  }

  const createApplication = deal => {
    setEditingApplication(null)
    setCreatingDeal(deal)
    setApplicationForm({
      application_type: deal.dno_application_type || "",
      dno_provider: deal.dno_provider || "",
      import_mpan: deal.mpan || "",
      export_mpan: isSsenNorthScotland(deal.dno_provider) ? SSEN_CUSTOMER_DIRECT : "",
      submitted_at: "",
      submission_method: "",
      submitted_by: "",
      dno_reference: "",
      status: "Draft",
      export_mpan_received_at: ""
    })
  }

  const editApplication = row => {
    setCreatingDeal(null)
    setEditingApplication(row)
    setApplicationForm({
      application_type: row.application_type || "",
      dno_provider: row.dno_provider || row.deals?.dno_provider || "",
      import_mpan: row.import_mpan || row.deals?.mpan || "",
      export_mpan: isSsenNorthScotland(row.dno_provider || row.deals?.dno_provider) && (!clean(row.export_mpan) || clean(row.export_mpan).toUpperCase() === "N/A") ? SSEN_CUSTOMER_DIRECT : row.export_mpan || "",
      submitted_at: row.submitted_at ? String(row.submitted_at).slice(0,10) : "",
      submission_method: row.submission_method || "",
      submitted_by: row.submitted_by || "",
      dno_reference: row.dno_reference || "",
      status: row.status || "Draft",
      export_mpan_received_at: row.export_mpan_received_at ? String(row.export_mpan_received_at).slice(0,10) : ""
    })
  }

  const saveCreatedApplication = async () => {
    if (!creatingDeal) return
    if (!applicationForm.application_type) {
      setError("Select G98 or G99 before creating the application.")
      return
    }
    setSavingApplication(true)
    setError("")
    try {
      const payload = {
        deal_id: creatingDeal.id,
        ...applicationForm,
        submitted_by: applicationForm.submitted_by || null,
        submitted_at: applicationForm.submitted_at || null,
        export_mpan_received_at: applicationForm.export_mpan_received_at || null
      }
      const { error: insertError } = await supabase.from("dno_applications").insert(payload)
      if (insertError) throw insertError
      setCreatingDeal(null)
      setTab("open")
      setRefreshKey(v=>v+1)
    } catch (e) {
      setError(e.message || "Unable to create DNO application.")
    } finally {
      setSavingApplication(false)
    }
  }

  const saveEditedApplication = async () => {
    if (!editingApplication) return
    if (!["G98", "G99"].includes(applicationForm.application_type)) {
      setError("Please select an application type (G98 or G99) before saving.")
      return
    }
    setSavingApplication(true)
    setError("")
    try {
      const payload = {
        ...applicationForm,
        submitted_by: applicationForm.submitted_by || null,
        submitted_at: applicationForm.submitted_at || null,
        export_mpan_received_at: applicationForm.export_mpan_received_at || null,
        updated_at: new Date().toISOString()
      }
      const { error: saveError } = await supabase.from("dno_applications")
        .update(payload).eq("id", editingApplication.id)
      if (saveError) throw saveError
      const updatedRow = { ...editingApplication, ...payload }
      setOpenRows(rows => COMPLETE_STATUSES.includes(payload.status) ? rows.filter(row=>row.id!==editingApplication.id) : OPEN_STATUSES.includes(payload.status) ? (rows.some(row=>row.id===editingApplication.id)?rows.map(row=>row.id===editingApplication.id?updatedRow:row):[updatedRow,...rows]) : rows)
      setCompleteRows(rows => OPEN_STATUSES.includes(payload.status) ? rows.filter(row=>row.id!==editingApplication.id) : COMPLETE_STATUSES.includes(payload.status) ? (rows.some(row=>row.id===editingApplication.id)?rows.map(row=>row.id===editingApplication.id?updatedRow:row):[updatedRow,...rows]) : rows)
      setApprovedMissingRows(rows => payload.status === "Approved" && missingApplicationFields(updatedRow).length > 0 ? (rows.some(row=>row.id===editingApplication.id)?rows.map(row=>row.id===editingApplication.id?updatedRow:row):[updatedRow,...rows]) : rows.filter(row=>row.id!==editingApplication.id))
      setEditingApplication(null)
    } catch (e) {
      setError(e.message || "Unable to save DNO application.")
    } finally {
      setSavingApplication(false)
    }
  }

  return <section style={{maxWidth:1500,margin:"0 auto",padding:"8px 0 32px"}}>
    <div style={{background:"linear-gradient(110deg,#142f55,#245b91)",borderRadius:14,padding:"22px 25px",color:"#fff",display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,marginBottom:18}}>
      <div style={{display:"flex",alignItems:"center",gap:15}}>
        <div style={{width:46,height:46,borderRadius:12,background:"rgba(255,255,255,.13)",display:"grid",placeItems:"center"}}><Zap size={23}/></div>
        <div><div style={{fontSize:10,letterSpacing:".12em",fontWeight:800,opacity:.8}}>HOMESHIELD · NETWORK APPLICATIONS</div><h1 style={{margin:"4px 0",fontSize:25}}>DNO Applications</h1><div style={{fontSize:12,opacity:.85}}>Track G98 and G99 applications and identify solar deals that still need an application.</div></div>
      </div>
      <button onClick={()=>setRefreshKey(v=>v+1)} disabled={loading} style={{height:38,border:"1px solid rgba(255,255,255,.35)",borderRadius:8,background:"rgba(255,255,255,.12)",color:"#fff",padding:"0 13px",display:"inline-flex",alignItems:"center",gap:7,cursor:"pointer",fontWeight:700,fontSize:11}}><RefreshCw size={14}/> Refresh</button>
    </div>
    {error&&<div style={{padding:12,background:"#fff1f0",color:"#b42318",borderRadius:9,fontSize:12,marginBottom:12}}>{error}</div>}
    <style>{`.dno-analytics-grid{display:grid;grid-template-columns:minmax(190px,0.72fr) minmax(560px,2.15fr) minmax(360px,1.2fr);gap:24px;align-items:start}.dno-analytics-grid>div{min-width:0}.dno-monthly-chart{width:100%;overflow-x:auto}.dno-supplier-chart{grid-template-columns:minmax(145px,0.8fr) minmax(0,1.2fr)}@media(min-width:1500px){.dno-analytics-grid{grid-template-columns:210px minmax(650px,2fr) minmax(390px,1.1fr);gap:28px}}@media(max-width:1100px) and (min-width:761px){.dno-analytics-grid{grid-template-columns:180px minmax(420px,1fr);gap:18px}.dno-analytics-grid>div:last-child{grid-column:1/-1;border-left:0!important;border-top:1px solid #edf0f4;padding:16px 0 0!important}.dno-supplier-chart{grid-template-columns:180px minmax(0,1fr)}}@media(max-width:760px){.dno-analytics-grid{grid-template-columns:minmax(0,1fr)!important;gap:16px!important;padding:14px!important}.dno-analytics-grid>div{min-width:0!important;width:100%;border-left:0!important;border-top:1px solid #edf0f4;padding:14px 0 0!important}.dno-analytics-grid>div:first-child{border-top:0;padding-top:0!important}.dno-monthly-chart{overflow-x:auto}.dno-monthly-chart svg{min-width:520px}.dno-supplier-chart{grid-template-columns:minmax(0,1fr)!important;gap:12px!important}.dno-supplier-chart svg{max-width:180px}}`}</style><div className="dno-analytics-grid" style={{...cardStyle,padding:20,marginBottom:16}}>
      <div style={{display:"flex",flexDirection:"column",gap:10,justifyContent:"center",paddingRight:4}}>
        <div style={{fontSize:10,fontWeight:800,color:"#667085",letterSpacing:".08em",textTransform:"uppercase",marginBottom:1}}>Average turnaround</div>
        {[["ytd","Year to date"],["last4Weeks","Last 4 weeks"],["lastWeek","Last week"]].map(([period,label])=><div key={period} style={{padding:"12px 10px",border:"1px solid #e5eaf0",borderRadius:10,background:"#f8fafc"}}>
          <div style={{fontSize:11,fontWeight:800,color:"#475467",marginBottom:8}}>{label}</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
            {["G98","G99"].map(type=>{const stat=turnaroundPeriodStats[period]?.[type];const accent=type==="G98"?"#2563eb":"#16a34a";return <div key={type} style={{borderLeft:"3px solid "+accent,paddingLeft:7,minWidth:0}}>
              <div style={{fontSize:10,fontWeight:800,color:"#475467"}}>{type}</div>
              <div style={{fontSize:20,fontWeight:800,lineHeight:1.1,color:"#1d2939",marginTop:4}}>{loading?"—":stat?stat.average.toFixed(1):"—"}<span style={{fontSize:9,fontWeight:650,color:"#667085",marginLeft:2}}>d</span></div>
              <div style={{fontSize:9,color:"#667085",marginTop:3}}>{loading?"Loading":stat?stat.count+" completed":"No completed apps"}</div>
            </div>})}
          </div>
        </div>)}
      </div>
      <div style={{minWidth:0,paddingRight:2}}>
        <div style={{display:"flex",flexDirection:"column",alignItems:"stretch",gap:12,marginBottom:12}}>
          <div><div style={{fontSize:15,fontWeight:750,color:"#1d2939",letterSpacing:"-.01em"}}>Monthly average days to export MPAN</div><div style={{fontSize:11,color:"#667085",marginTop:4}}>Submission month to export MPAN received · completed applications only</div></div>
          {(()=>{
            const totals=decisionStats.reduce((acc,item)=>{
              if(!acc[item.method])acc[item.method]={count:0,totalDays:0}
              acc[item.method].count+=item.count
              acc[item.method].totalDays+=item.average*item.count
              return acc
            },{})
            const methods=Object.entries(totals).sort(([a],[b])=>a.localeCompare(b))
            const palette=["#16a34a","#2563eb","#d97706","#9333ea","#0891b2","#db2777","#65a30d","#ea580c"]
            return <div style={{display:"flex",gap:8,alignItems:"stretch",flexWrap:"wrap"}}>
              {methods.map(([method,stats],index)=><div key={method} style={{padding:"6px 9px",border:"1px solid #e8edf3",borderRadius:8,background:"#fff",minWidth:84}}>
                <div style={{display:"flex",alignItems:"center",gap:5,fontSize:9,fontWeight:800,color:"#667085",textTransform:"uppercase"}}><span style={{width:6,height:6,borderRadius:"50%",background:palette[index%palette.length]}}/>{method}</div>
                <div style={{fontSize:13,fontWeight:800,color:"#1d2939",marginTop:3}}>{(stats.totalDays/stats.count).toFixed(1)} <span style={{fontSize:9,fontWeight:500,color:"#667085"}}>days</span></div>
                <div style={{fontSize:9,color:"#98a2b3"}}>{stats.count} applications</div>
              </div>)}
            </div>
          })()}
        </div>
                      {loading ? <div style={{padding:18,textAlign:"center",fontSize:12,color:"#667085"}}>Loading decision times…</div> :
      decisionStats.length===0 ? <div style={{padding:18,textAlign:"center",fontSize:12,color:"#667085"}}>No applications have both a submitted date and export MPAN received date yet.</div> : (() => {
        const months=[...new Set(decisionStats.map(item=>item.month))].sort()
        const series=[...new Set(decisionStats.map(item=>item.method+"||"+item.type))].map(key=>{
          const [method,type]=key.split("||")
          return {key,method,type,values:months.map(month=>decisionStats.find(item=>item.month===month&&item.method===method&&item.type===type)||null)}
        })
        const maxDays=Math.max(10,...decisionStats.map(item=>item.average))
        const width=900,height=190,left=48,right=12,top=12,bottom=34
        const plotWidth=width-left-right,plotHeight=height-top-bottom
        const x=i=>months.length===1?left+plotWidth/2:left+i*plotWidth/(months.length-1)
        const y=value=>top+plotHeight-(value/maxDays)*plotHeight
        const palette=["#16a34a","#2563eb","#d97706","#9333ea","#0891b2","#db2777","#65a30d","#ea580c"]
        const colors=Object.fromEntries(series.map((item,index)=>[item.key,palette[index%palette.length]]))
        return <div>
          <div className="dno-monthly-chart" style={{width:"100%",maxWidth:980,margin:"0 auto",overflowX:"auto"}}>
            <svg viewBox={"0 0 "+width+" "+height} role="img" aria-label="Line chart of average decision turnaround by month" style={{width:"100%",minWidth:Math.max(560,months.length*58),height:"auto",display:"block"}}>
              {[0,0.25,0.5,0.75,1].map(fraction=><g key={fraction}>
                <line x1={left} x2={width-right} y1={y(maxDays*fraction)} y2={y(maxDays*fraction)} stroke="#e9edf2" strokeDasharray="3 4"/>
                <text x={left-9} y={y(maxDays*fraction)+4} textAnchor="end" fontSize="10" fill="#667085">{Math.round(maxDays*fraction)}d</text>
              </g>)}
              {months.map((month,i)=><text key={month} x={x(i)} y={height-10} textAnchor="middle" fontSize="9" fill="#667085">{new Date(month+"-01T00:00:00").toLocaleDateString("en-GB",{month:"short",year:"2-digit"})}</text>)}
              {series.map(item=>{
                const points=item.values.map((value,i)=>value?{x:x(i),y:y(value.average),value}:null).filter(Boolean)
                const path=points.map((point,i)=>(i?"L":"M")+point.x+" "+point.y).join(" ")
                return <g key={item.key}>
                  {points.length>1&&<path d={path} fill="none" stroke={colors[item.key]} strokeWidth="2" strokeDasharray={item.method.toLowerCase()==="email"?"7 5":undefined} strokeLinecap="round" strokeLinejoin="round"/>}
                  {points.map((point,i)=><g key={i}>
                    <circle cx={point.x} cy={point.y} r="3.5" fill={colors[item.key]} stroke="#fff" strokeWidth="1.5">
                      <title>{item.method} · {item.type} · {months.find((m,index)=>x(index)===point.x)}: {point.value.average.toFixed(1)} days ({point.value.count} applications)</title>
                    </circle>
                  </g>)}
                </g>
              })}
            </svg>
          </div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))",gap:"5px 12px",marginTop:5}}>
            {series.map(item=><div key={item.key} style={{display:"flex",alignItems:"center",gap:7,fontSize:10,color:"#475467",minWidth:0}}>
              <span style={{width:18,height:0,borderTop:"3px "+(item.method.toLowerCase()==="email"?"dashed":"solid")+" "+colors[item.key],flexShrink:0}}/>
              <span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{item.method} · {item.type}</span>
            </div>)}
          </div>
        </div>
      })()}
      </div>
      <div style={{borderLeft:"1px solid #edf0f4",paddingLeft:20,minWidth:0}}>
        <div style={{fontSize:15,fontWeight:750,color:"#1d2939",letterSpacing:"-.01em"}}>Turnaround by DNO supplier</div>
        <div style={{fontSize:11,color:"#667085",marginTop:4}}>Share of completed applications and average days to MPAN received</div>
                {loading ? <div style={{padding:18,textAlign:"center",fontSize:12,color:"#667085"}}>Loading DNO breakdown…</div> : dnoSupplierStats.length===0 ? <div style={{padding:18,textAlign:"center",fontSize:12,color:"#667085"}}>No completed applications with a DNO supplier recorded.</div> : (()=>{
          const palette=["#2563eb","#16a34a","#d97706","#9333ea","#0891b2","#db2777","#65a30d","#ea580c","#64748b"]
          const total=dnoSupplierStats.reduce((sum,item)=>sum+item.count,0)
          let angle=-Math.PI/2
          const slices=dnoSupplierStats.map((item,index)=>{
            const next=angle+(item.count/total)*Math.PI*2
            const slice={...item,color:palette[index%palette.length],path:pieSlicePath(110,100,78,angle,next),share:item.count/total*100}
            angle=next
            return slice
          })
          return <div className="dno-supplier-chart" style={{display:"grid",gridTemplateColumns:"minmax(135px,0.8fr) minmax(0,1.2fr)",alignItems:"center",gap:14,marginTop:14}}>
            <svg viewBox="0 0 220 200" role="img" aria-label="Pie chart showing completed applications by DNO supplier" style={{width:"100%",maxWidth:190,height:"auto",display:"block",margin:"0 auto"}}>
              {slices.map(item=><path key={item.supplier} d={item.path} fill={item.color} stroke="#fff" strokeWidth="2"><title>{item.supplier}: {item.count} applications, {item.average.toFixed(1)} average days</title></path>)}
              <text x="110" y="96" textAnchor="middle" fontSize="20" fontWeight="800" fill="#fff" stroke="#111827" strokeWidth="3" strokeLinejoin="round" paintOrder="stroke" style={{filter:"drop-shadow(0 1px 1px rgba(0,0,0,.45))"}}>{total}</text>
              <text x="110" y="112" textAnchor="middle" fontSize="10" fill="#667085">total apps</text>
            </svg>
            <div style={{display:"grid",gap:8,minWidth:0}}>
              {slices.map(item=><div key={item.supplier} style={{display:"grid",gridTemplateColumns:"10px minmax(0,1fr)",gap:"3px 8px",alignItems:"start"}}>
                <span style={{width:10,height:10,borderRadius:3,background:item.color,marginTop:4}}/>
                <div style={{minWidth:0}}>
                  <div style={{fontSize:12,fontWeight:700,color:"#344054",lineHeight:1.4,overflowWrap:"anywhere"}}>{item.supplier} <span style={{fontWeight:500,color:"#98a2b3"}}>({item.share.toFixed(0)}%)</span></div>
                  <div style={{fontSize:11,color:"#667085",marginTop:3}}>{item.average.toFixed(1)} avg days · {item.count} apps</div>
                  <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:8,marginTop:7}}>
                    {["G98","G99"].map(type=>{
                      const stat=item.types?.[type] || {count:0,average:null}
                      return <div key={type} style={{background:"#f8fafc",border:"1px solid #edf0f4",borderRadius:7,padding:"7px 8px"}}>
                        <div style={{fontSize:10,fontWeight:800,color:type==="G98"?"#2563eb":"#16803c"}}>{type}</div>
                        <div style={{fontSize:12,fontWeight:750,color:"#344054",marginTop:3}}>{stat.count} apps</div>
                        <div style={{fontSize:10,color:"#667085",marginTop:2}}>{stat.count && Number.isFinite(stat.average)?stat.average.toFixed(1)+" avg days":"No completed apps"}</div>
                      </div>
                    })}
                  </div>
                </div>
              </div>)}
            </div>
          </div>
        })()}
        <div style={{borderTop:"1px solid #edf0f4",marginTop:18,paddingTop:16}}>
          <div style={{fontSize:15,fontWeight:750,color:"#1d2939",letterSpacing:"-.01em"}}>Turnaround by submitted by</div>
          <div style={{fontSize:11,color:"#667085",marginTop:4}}>Share of completed applications and average days to MPAN received</div>
          {loading ? <div style={{padding:14,textAlign:"center",fontSize:12,color:"#667085"}}>Loading submitted-by breakdown…</div> : submittedByStats.length===0 ? <div style={{padding:14,textAlign:"center",fontSize:12,color:"#667085"}}>No completed applications with a submitted-by user recorded.</div> : <div style={{display:"grid",gap:9,marginTop:12}}>
            {submittedByStats.map((item,index)=>{
              const total=submittedByStats.reduce((sum,entry)=>sum+entry.count,0)
              const share=item.count/total*100
              const colors=["#2563eb","#16a34a","#d97706","#9333ea","#0891b2","#db2777","#65a30d","#ea580c","#64748b"]
              return <div key={item.id} style={{display:"grid",gridTemplateColumns:"10px minmax(0,1fr)",gap:"3px 8px",alignItems:"start"}}>
                <span style={{width:10,height:10,borderRadius:3,background:colors[index%colors.length],marginTop:4}}/>
                <div style={{minWidth:0}}>
                  <div style={{fontSize:12,fontWeight:700,color:"#344054",lineHeight:1.4,overflowWrap:"anywhere"}}>{item.name} <span style={{fontWeight:500,color:"#98a2b3"}}>({share.toFixed(0)}%)</span></div>
                  <div style={{fontSize:11,color:"#667085",marginTop:3}}>{item.average.toFixed(1)} avg days · {item.count} apps</div>
                </div>
              </div>
            })}
          </div>}
        </div>
      </div>
    </div>
    <div style={{display:"flex",gap:6,borderBottom:"1px solid #e5eaf0",marginBottom:14}}>
      {[["missing","Deals without applications",missingRows.length],["open","Open Applications",openRows.length],["approvedMissing","Approved – Information Missing",approvedMissingRows.length],["complete","Complete Applications",completeRows.length]].map(([key,label,count])=><button key={key} onClick={()=>setTab(key)} style={{border:0,borderBottom:tab===key?"3px solid #175cd3":"3px solid transparent",background:"transparent",padding:"12px 14px",fontSize:12,fontWeight:700,color:tab===key?"#175cd3":"#667085",cursor:"pointer"}}>{label}{count!==null&&<span style={{marginLeft:7,background:key==="approvedMissing"?"#b42318":key==="complete"?"#166534":"#173f73",color:"#fff",borderRadius:20,padding:"2px 7px",display:"inline-block",minWidth:22,textAlign:"center",fontVariantNumeric:"tabular-nums"}}>{count}</span>}</button>)}
    </div>
    {<div style={cardStyle}>
      <div style={{padding:14,borderBottom:"1px solid #edf0f4",display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
        <div style={{position:"relative",maxWidth:480,flex:"1 1 300px"}}>
          <Search size={15} style={{position:"absolute",left:11,top:11,color:"#98a2b3"}}/>
          <input value={tab==="open"?openSearch:tab==="complete"?completeSearch:missingSearch} onChange={e=>tab==="open"?setOpenSearch(e.target.value):tab==="complete"?setCompleteSearch(e.target.value):setMissingSearch(e.target.value)} placeholder={tab==="open"||tab==="complete"?"Search customer, postcode, DNO reference or type":"Search customer, postcode, contract or stage"} style={{...inputStyle,paddingLeft:34}}/>
        </div>
        {tab==="open" && <select value={openStatusFilter} onChange={e=>{setOpenStatusFilter(e.target.value);setOpenPage(0)}} aria-label="Filter open applications by status" style={{padding:"10px 12px",border:"1px solid #d9e1e9",borderRadius:8,fontSize:12,background:"#fff",minWidth:170,color:"#344054"}}><option>All statuses</option>{OPEN_STATUSES.map(status=><option key={status} value={status}>{status}</option>)}</select>}
        {tab==="missing" && <div style={{display:"flex",alignItems:"center",gap:18,flexWrap:"wrap"}}>
          <label style={{display:"inline-flex",alignItems:"center",gap:8,fontSize:12,fontWeight:650,color:"#344054",whiteSpace:"nowrap",cursor:"pointer"}}>
            <input type="checkbox" checked={includeCompletedDeals} onChange={e=>{setIncludeCompletedDeals(e.target.checked);setMissingPage(0)}}/>
            Include deals with completion dates
          </label>
          <label style={{display:"inline-flex",alignItems:"center",gap:8,fontSize:12,fontWeight:650,color:"#344054",whiteSpace:"nowrap",cursor:"pointer"}}>
            <input type="checkbox" checked={includeInstallationStartDeals} onChange={e=>{setIncludeInstallationStartDeals(e.target.checked);setMissingPage(0)}}/>
            Include deals with installation start dates
          </label>
        </div>}
      </div>
      <div style={{overflowX:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:12,minWidth:tab==="open"?1050:1000}}>
          {tab==="open" || tab==="complete" || tab==="approvedMissing" ? <>
            <thead><tr style={{background:"#f8fafc",textAlign:"left",color:"#667085"}}>{(tab==="approvedMissing" ? ["Customer / Contract","Postcode","Type","DNO provider","Missing information","Status","Submitted","Deal stage",""] : ["Customer / Contract","Postcode","Type","DNO provider","Export MPAN","DNO reference","Status","Submitted","Deal stage",""]).map(h=><th key={h} style={{padding:"11px 12px",fontWeight:650,whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
            <tbody>
              {loading?<tr><td colSpan="9" style={{padding:30,textAlign:"center",color:"#667085"}}>Loading applications…</td></tr>:
              visibleRows.length===0?<tr><td colSpan="9" style={{padding:34,textAlign:"center",color:"#667085"}}><FileText size={22} style={{display:"block",margin:"0 auto 8px",opacity:.5}}/>{tab==="open"?"No open applications found.":tab==="approvedMissing"?"No approved applications have missing information.":"No complete applications found."}</td></tr>:
              visibleRows.map(row=>{const d=row.deals||{};return <tr key={row.id} onClick={()=>editApplication(row)} style={{borderTop:"1px solid #edf0f4",cursor:"pointer"}}>
                <td style={{padding:"12px",fontWeight:650,color:"#1d2939"}}>{d.customer_name||"Unnamed customer"}<div style={{fontSize:10,color:"#98a2b3",marginTop:3}}>{d.contract_number||"No contract number"}</div></td>
                <td style={{padding:"12px"}}>{d.postcode||"—"}</td><td style={{padding:"12px"}}><span style={{background:row.application_type==="G98"?"#dcfce7":"#dbeafe",color:row.application_type==="G98"?"#166534":"#1d4ed8",padding:"4px 7px",borderRadius:5,fontWeight:700}}>{row.application_type}</span></td>
                <td style={{padding:"12px"}}>{row.dno_provider||d.dno_provider||"—"}</td>{tab==="approvedMissing" ? <td style={{padding:"12px",color:"#b54708",fontWeight:650}}>{missingApplicationFields(row).join(", ")}</td> : <><td style={{padding:"12px",fontFamily:"monospace"}}>{row.export_mpan||"—"}</td><td style={{padding:"12px"}}>{row.dno_reference||"—"}</td></>}
                <td style={{padding:"12px"}}><span style={{display:"inline-flex",alignItems:"center",padding:"4px 9px",borderRadius:999,fontSize:10,fontWeight:750,whiteSpace:"nowrap",background:row.status==="Draft"?"#f2f4f7":row.status==="Submitted"?"#ffedd5":row.status==="More Information Required"?"#fef3c7":row.status==="Approved"?"#dcfce7":"#fee4e2",color:row.status==="Draft"?"#475467":row.status==="Submitted"?"#c2410c":row.status==="More Information Required"?"#92400e":row.status==="Approved"?"#166534":"#b42318"}}>{row.status}</span></td><td style={{padding:"12px",whiteSpace:"nowrap"}}>{dateLabel(row.submitted_at)}</td><td style={{padding:"12px"}}>{d.pipedrive_stage||"—"}</td>
                <td style={{padding:"12px"}}><button onClick={()=>editApplication(row)} style={{...buttonStyle,padding:"6px 8px",background:"#eff6ff",color:"#175cd3"}}>Edit application</button></td>
              </tr>})}
            </tbody>
          </> : <>
            <thead><tr style={{background:"#f8fafc",textAlign:"left",color:"#667085"}}>{["Customer / Contract","Postcode","DNO provider","Application type","Import MPAN","Sale date","Deal stage","G98 form",""].map(h=><th key={h} style={{padding:"11px 12px",fontWeight:650,whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
            <tbody>
              {loading?<tr><td colSpan="9" style={{padding:30,textAlign:"center",color:"#667085"}}>Loading solar deals…</td></tr>:
              visibleRows.length===0?<tr><td colSpan="9" style={{padding:34,textAlign:"center",color:"#667085"}}><Sun size={22} style={{display:"block",margin:"0 auto 8px",opacity:.5}}/>All matching solar deals currently have an application.</td></tr>:
              visibleRows.map(d=><tr key={d.id} style={{borderTop:"1px solid #edf0f4"}}>
                <td style={{padding:"12px",fontWeight:650,color:"#1d2939"}}>{d.customer_name||"Unnamed customer"}<div style={{fontSize:10,color:"#98a2b3",marginTop:3}}>{d.contract_number||"No contract number"}</div></td>
                <td style={{padding:"12px"}}>{d.postcode||"—"}</td><td style={{padding:"12px"}}>{d.dno_provider||"—"}</td>
                <td onClick={e=>e.stopPropagation()} style={{padding:7,borderBottom:"1px solid #edf1f5",fontSize:11,whiteSpace:"nowrap"}}>{d.dno_application_type ? <span style={{display:"inline-block",padding:"4px 8px",borderRadius:5,fontWeight:700,background:d.dno_application_type==="G98"?"#dcfce7":"#dbeafe",color:d.dno_application_type==="G98"?"#166534":"#1d4ed8"}}>{d.dno_application_type}</span> : <select aria-label={`Set DNO application type for ${d.customer_name || d.contract_number}`} defaultValue="" onChange={e=>{if(e.target.value) saveApplicationType(d.id,e.target.value)}} disabled={!!saving[`${d.id}:dno_application_type`]} style={{padding:"6px 8px",border:"1px solid #d9e1e9",borderRadius:6,fontSize:11,background:"#fff",minWidth:100}}><option value="" disabled>Select type</option><option value="G98">G98</option><option value="G99">G99</option></select>}</td><td style={{padding:"12px",fontFamily:"monospace"}}>{d.mpan||"—"}</td>
                <td style={{padding:"12px",whiteSpace:"nowrap"}}>{dateLabel(d.sale_date)}</td><td style={{padding:"12px"}}>{d.pipedrive_stage||"—"}</td>
                <td style={{padding:"12px"}}>{d.dno_application_type === "G98" ? <button type="button" onClick={()=>downloadG98Form(d)} style={{...buttonStyle,padding:"6px 8px",background:"#175cd3",color:"#fff"}}>Download G98</button> : "—"}</td>
                <td style={{padding:"12px"}}><button onClick={()=>createApplication(d)} style={{...buttonStyle,padding:"6px 8px",background:"#175cd3",color:"#fff",whiteSpace:"nowrap"}}>Create application</button></td>
              </tr>)}
            </tbody>
          </>}
        </table>
      </div>
      <div style={{padding:12,display:"flex",justifyContent:"space-between",alignItems:"center",borderTop:"1px solid #edf0f4",fontSize:11,color:"#667085"}}>
        <span>{currentRows.length===0?0:currentPage*PAGE_SIZE+1}–{Math.min((currentPage+1)*PAGE_SIZE,currentRows.length)} of {currentRows.length}</span>
        <div style={{display:"flex",gap:7,alignItems:"center"}}><button disabled={currentPage===0||loading} onClick={()=>setCurrentPage(p=>Math.max(0,p-1))} style={{...buttonStyle,background:"#f2f4f7",color:"#344054",opacity:currentPage===0?.45:1}}><ChevronLeft size={14}/> Previous</button><span>Page {currentPage+1} of {totalPages}</span><button disabled={currentPage+1>=totalPages||loading} onClick={()=>setCurrentPage(p=>p+1)} style={{...buttonStyle,background:"#f2f4f7",color:"#344054",opacity:currentPage+1>=totalPages?.45:1}}>Next <ChevronRight size={14}/></button></div>
      </div>
    </div>}

    {(editingApplication || creatingDeal) && <div onClick={()=>!savingApplication&&(setEditingApplication(null),setCreatingDeal(null))} style={{position:"fixed",inset:0,zIndex:10000,background:"rgba(15,23,42,.58)",display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
      <div onClick={e=>e.stopPropagation()} style={{background:"#fff",borderRadius:14,width:"min(760px,100%)",maxHeight:"90vh",overflowY:"auto",boxShadow:"0 24px 70px rgba(0,0,0,.25)"}}>
        <div style={{padding:"18px 22px",borderBottom:"1px solid #e5eaf0",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div><div style={{fontSize:10,fontWeight:800,letterSpacing:".1em",color:"#64748b"}}>{creatingDeal?"NEW DNO APPLICATION":"DNO APPLICATION"}</div><h2 style={{margin:"4px 0 0",fontSize:20,color:"#172033"}}>{creatingDeal?.customer_name || editingApplication?.deals?.customer_name || "Application details"}</h2><div style={{fontSize:12,color:"#667085"}}>{creatingDeal?.contract_number || editingApplication?.deals?.contract_number || ""}</div></div>
          <button onClick={()=>{setEditingApplication(null);setCreatingDeal(null)}} style={{...buttonStyle,background:"#f2f4f7",color:"#344054"}}>Close</button>
        </div>
<div style={{padding:22,display:"grid",gap:20}}>
          <section>
            <div style={{fontSize:13,fontWeight:800,color:"#175cd3",marginBottom:12,paddingBottom:8,borderBottom:"1px solid #e5eaf0"}}>Application info</div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:14}}>
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>Application type<select value={applicationForm.application_type} onChange={e=>setApplicationForm(f=>({...f,application_type:e.target.value}))} style={inputStyle}><option value="">Select type</option><option value="G98">G98</option><option value="G99">G99</option></select></label>
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>DNO provider<input value={applicationForm.dno_provider} onChange={e=>setApplicationForm(f=>({...f,dno_provider:e.target.value,export_mpan:isSsenNorthScotland(e.target.value)?SSEN_CUSTOMER_DIRECT:f.export_mpan}))} style={inputStyle}/></label>
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>Import MPAN<input value={applicationForm.import_mpan} onChange={e=>setApplicationForm(f=>({...f,import_mpan:e.target.value}))} style={inputStyle}/></label>
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>DNO reference<input value={applicationForm.dno_reference} onChange={e=>setApplicationForm(f=>({...f,dno_reference:e.target.value}))} style={inputStyle}/></label>
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>Submission method<input value={applicationForm.submission_method} onChange={e=>setApplicationForm(f=>({...f,submission_method:e.target.value}))} style={inputStyle}/></label>
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>Submitted by<select value={applicationForm.submitted_by || ""} onChange={e=>setApplicationForm(f=>({...f,submitted_by:e.target.value}))} style={inputStyle}><option value="">Not assigned</option>{profiles.map(profile=><option key={profile.id} value={profile.id}>{profile.full_name || "Unnamed user"}</option>)}</select></label>
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>Submitted date<input type="date" value={applicationForm.submitted_at} onChange={e=>setApplicationForm(f=>({...f,submitted_at:e.target.value}))} style={inputStyle}/></label>
            </div>
          </section>
          <section>
            <div style={{fontSize:13,fontWeight:800,color:"#175cd3",marginBottom:12,paddingBottom:8,borderBottom:"1px solid #e5eaf0"}}>Export MPAN info</div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:14}}>
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>Export MPAN<input value={applicationForm.export_mpan} onChange={e=>setApplicationForm(f=>({...f,export_mpan:e.target.value}))} style={inputStyle}/></label>
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>Status<select value={applicationForm.status} onChange={e=>setApplicationForm(f=>({...f,status:e.target.value}))} style={inputStyle}><option>Draft</option><option>Submitted</option><option>Approved</option><option>Rejected</option><option>More Information Required</option></select></label>
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>Export MPAN received<input type="date" value={applicationForm.export_mpan_received_at} onChange={e=>setApplicationForm(f=>({...f,export_mpan_received_at:e.target.value}))} style={inputStyle}/></label>
            </div>
          </section>
        </div>
        <div style={{padding:"14px 22px",borderTop:"1px solid #e5eaf0",display:"flex",justifyContent:"flex-end",gap:8}}>
          <button onClick={()=>{setEditingApplication(null);setCreatingDeal(null)}} disabled={savingApplication} style={{...buttonStyle,background:"#f2f4f7",color:"#344054"}}>Cancel</button>
          <button onClick={creatingDeal?saveCreatedApplication:saveEditedApplication} disabled={savingApplication} style={{...buttonStyle,background:"#175cd3",color:"#fff"}}>{savingApplication?"Saving…":creatingDeal?"Create application":"Save changes"}</button>
        </div>
      </div>
    </div>}
  </section>
}
