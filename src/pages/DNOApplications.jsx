import React, { useCallback, useEffect, useMemo, useState } from "react"
import { Search, RefreshCw, FileText, Sun, Zap, ChevronLeft, ChevronRight, Download } from "lucide-react"
import { supabase } from "../lib/supabase"
import { downloadG98Form } from "./MissingMPAN"

const PAGE_SIZE = 30
const OPEN_STATUSES = ["Submitted", "More Information Required"]
const COMPLETE_STATUSES = ["Approved", "Rejected"]
const EXCLUDED_APPLICATION_STATUSES = ["Superseded"]
const inputStyle = { padding:"10px 12px",border:"1px solid #d9e1e9",borderRadius:8,fontSize:13,background:"#fff",width:"100%",boxSizing:"border-box" }
const buttonStyle = { border:0,borderRadius:8,padding:"9px 12px",fontWeight:650,fontSize:12,cursor:"pointer",display:"inline-flex",alignItems:"center",gap:7 }
const cardStyle = { background:"#fff",border:"1px solid #e5eaf0",borderRadius:12,overflow:"hidden" }
const dateLabel = value => value ? new Date(value).toLocaleDateString("en-GB") : "—"
const clean = value => String(value || "").trim()
const isSsenNorthScotland = value => clean(value).toLowerCase() === "scottish and southern electricity networks - north scotland"
const SSEN_CUSTOMER_DIRECT = "SSEN - Customer Direct"
const dnoProviderFromMpan = value => {
  const digits = String(value || "").replace(/[^0-9]/g, "")
  if (digits.length !== 13) return null
  const providers = {
    "10":"UK Power Networks - Eastern",
    "11":"National Grid Electricity Distribution - East Midlands",
    "12":"UK Power Networks - London",
    "13":"SP Energy Networks - Manweb",
    "14":"National Grid Electricity Distribution - West Midlands",
    "15":"Northern Powergrid - North East",
    "16":"Electricity North West",
    "17":"Scottish and Southern Electricity Networks - North Scotland",
    "18":"SP Energy Networks - Central and Southern Scotland",
    "19":"UK Power Networks - South East",
    "20":"Scottish and Southern Electricity Networks - Southern",
    "21":"National Grid Electricity Distribution - South Wales",
    "22":"National Grid Electricity Distribution - South West",
    "23":"Northern Powergrid - Yorkshire",
    "24":"Independent Power Networks",
    "25":"ESP Electricity",
    "26":"Energetics Electricity",
    "27":"The Electricity Network Company",
    "28":"EDF Energy (IDNO)",
    "29":"Harlaxton Energy Networks",
    "30":"Peel Electricity Networks",
    "31":"UK Power Distribution",
    "32":"Energy Assets Networks",
    "33":"Eclipse Power Networks",
    "34":"MUA Electricity",
    "35":"Fulcrum Electricity Assets",
    "36":"Vattenfall Networks",
    "37":"Forbury Assets",
    "38":"Indigo Power"
  }
  return providers[digits.slice(0,2)] || `Unrecognised distributor ID (${digits.slice(0,2)})`
}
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
  const [duplicateMpanRows,setDuplicateMpanRows] = useState([])
  const [solarMissingMcsRows,setSolarMissingMcsRows] = useState([])
  const [solarMissingMcsSearch,setSolarMissingMcsSearch] = useState("")
  const [solarMissingMcsPage,setSolarMissingMcsPage] = useState(0)
  const [pastInstallationOnly,setPastInstallationOnly] = useState(false)
  const [saving,setSaving] = useState({})
  const [editingApplication,setEditingApplication] = useState(null)
  const [creatingDeal,setCreatingDeal] = useState(null)
  const [applicationForm,setApplicationForm] = useState({})
  const [savingApplication,setSavingApplication] = useState(false)
  const [updatingDnoProviders,setUpdatingDnoProviders] = useState(false)
  const [dnoProviderUpdateMessage,setDnoProviderUpdateMessage] = useState("")
  const [profiles,setProfiles] = useState([])
  const [decisionStats,setDecisionStats] = useState([])
  const [dnoSupplierStats,setDnoSupplierStats] = useState([])
  const [submittedByStats,setSubmittedByStats] = useState([])
  const [monthlySubmittedByStats,setMonthlySubmittedByStats] = useState({months:[],people:[]})
  const [monthlyTurnaroundStats,setMonthlyTurnaroundStats] = useState({submitted:[],received:[]})
  const [solarDealStatusBreakdown,setSolarDealStatusBreakdown] = useState({total:0,noApplication:0,submitted:0,approved:0})
  const [turnaroundDateBasis,setTurnaroundDateBasis] = useState("submitted")
  const [turnaroundBreakdown,setTurnaroundBreakdown] = useState("type")
  const [turnaroundMetric,setTurnaroundMetric] = useState("turnaround")
  const [submissionMethodStats,setSubmissionMethodStats] = useState([])
  const [turnaroundPeriodStats,setTurnaroundPeriodStats] = useState({ytd:{G98:null,G99:null},last4Weeks:{G98:null,G99:null},lastWeek:{G98:null,G99:null}})
  const [openSearch,setOpenSearch] = useState("")
  const [openStatusFilter,setOpenStatusFilter] = useState("All statuses")
  const [openTypeFilter,setOpenTypeFilter] = useState("All types")
  const [openSubmittedByFilter,setOpenSubmittedByFilter] = useState("All submitters")
  const [hideCheckedToday,setHideCheckedToday] = useState(false)
  const [completeSearch,setCompleteSearch] = useState("")
  const [hideMcsHandoverSent,setHideMcsHandoverSent] = useState(false)
  const [missingSearch,setMissingSearch] = useState("")
  const [approvedTypeFilter,setApprovedTypeFilter] = useState("All types")
  const [approvedSubmittedByFilter,setApprovedSubmittedByFilter] = useState("All submitters")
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
      const [appsResult, solarResult, profilesResult, mcsDealsResult] = await Promise.all([
        supabase.from("dno_applications")
          .select("id,deal_id,application_type,dno_provider,import_mpan,export_mpan,submitted_at,submission_method,submitted_by,dno_reference,status,export_mpan_received_at,checked_at,created_at,updated_at")
          .order("updated_at",{ascending:false})
          .limit(5000),
        supabase.from("deals")
          .select("id,contract_number,customer_name,phone,email,address,postcode,product,pipedrive_stage,sale_date,mpan,dno_provider,dno_application_type,net_value,installation_completion_date,installation_start_date,current_epvs_calculation")
          .ilike("product","%solar%")
          .gte("sale_date","2025-01-01")
          .order("sale_date",{ascending:false})
          .limit(5000),
        supabase.from("profiles").select("id,full_name,display_name").eq("active",true).order("full_name"),
        supabase.from("deals")
          .select("id,contract_number,customer_name,address,postcode,product,pipedrive_stage,sale_date,installation_start_date,installation_completion_date,mcs_handover_pack_sent_date,mcs_handover_pack_sent_by")
          .ilike("product","%solar%")
          .not("sale_date","is",null)
          .order("sale_date",{ascending:false})
          .limit(10000)
      ])
      if (appsResult.error) throw appsResult.error
      if (solarResult.error) throw solarResult.error
      if (profilesResult.error) throw profilesResult.error
      if (mcsDealsResult.error) throw mcsDealsResult.error
      setProfiles(profilesResult.data || [])
      setSolarMissingMcsRows((mcsDealsResult.data || []).filter(deal =>
        (!deal.mcs_handover_pack_sent_date || !deal.mcs_handover_pack_sent_by) &&
        !["customer cancelled","decline"].includes(String(deal.pipedrive_stage || "").trim().toLowerCase())
      ))
      // Superseded applications remain in the database for audit history, but are excluded from operational queries.
      const allAppRows = (appsResult.data || []).filter(row => !EXCLUDED_APPLICATION_STATUSES.includes(String(row.status || "").trim()))
      const solarDeals = solarResult.data || []
      const eligibleSolarDeals = solarDeals.filter(deal => !["customer cancelled","decline"].includes(String(deal.pipedrive_stage || "").trim().toLowerCase()))
      const applicationsByDeal = new Map()
      allAppRows.forEach(row => {
        if (!row.deal_id) return
        if (!applicationsByDeal.has(row.deal_id)) applicationsByDeal.set(row.deal_id, [])
        applicationsByDeal.get(row.deal_id).push(String(row.status || "").trim().toLowerCase())
      })
      const solarStatusCounts = {total:eligibleSolarDeals.length,noApplication:0,submitted:0,approved:0}
      eligibleSolarDeals.forEach(deal => {
        const statuses = applicationsByDeal.get(deal.id) || []
        if (statuses.includes("approved")) solarStatusCounts.approved += 1
        else if (statuses.includes("submitted")) solarStatusCounts.submitted += 1
        else solarStatusCounts.noApplication += 1
      })
      setSolarDealStatusBreakdown(solarStatusCounts)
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
      // The snapshot breakdown uses the same completed-in-current-year window as the headline cards.
      const snapshotRows = allAppRows.filter(row => {
        if (!row.submitted_at || !row.export_mpan_received_at || !["G98","G99"].includes(row.application_type)) return false
        const submitted = new Date(String(row.submitted_at).slice(0,10) + "T00:00:00Z")
        const received = new Date(String(row.export_mpan_received_at).slice(0,10) + "T00:00:00Z")
        const days = (received.getTime() - submitted.getTime()) / 86400000
        return Number.isFinite(days) && days >= 0 && received >= startOfYear && received <= now
      })
      const supplierGroups = new Map()
      snapshotRows.forEach(row => {
        const submitted = new Date(String(row.submitted_at).slice(0,10) + "T00:00:00Z")
        const received = new Date(String(row.export_mpan_received_at).slice(0,10) + "T00:00:00Z")
        const days = (received.getTime() - submitted.getTime()) / 86400000
        const supplier = String(row.dno_provider || "").trim() || "Not specified"
        if (!supplierGroups.has(supplier)) supplierGroups.set(supplier,{supplier,totalDays:0,count:0,types:{G98:{totalDays:0,count:0},G99:{totalDays:0,count:0}}})
        const group = supplierGroups.get(supplier)
        group.totalDays += days
        group.count += 1
        if (["G98","G99"].includes(row.application_type)) {
          group.types[row.application_type].totalDays += days
          group.types[row.application_type].count += 1
        }
      })
      setDnoSupplierStats([...supplierGroups.values()].map(group=>({...group,average:group.totalDays/group.count,types:Object.fromEntries(Object.entries(group.types).map(([type,value])=>[type,{...value,average:value.count?value.totalDays/value.count:null}]))})).sort((a,b)=>b.count-a.count))
      const submissionMethodGroups = new Map()
      snapshotRows.forEach(row => {
        const submitted = new Date(String(row.submitted_at).slice(0,10) + "T00:00:00Z")
        const received = new Date(String(row.export_mpan_received_at).slice(0,10) + "T00:00:00Z")
        const days = (received.getTime() - submitted.getTime()) / 86400000
        const method = String(row.submission_method || "").trim() || "Not specified"
        if (!submissionMethodGroups.has(method)) submissionMethodGroups.set(method,{method,totalDays:0,count:0,types:{G98:{totalDays:0,count:0},G99:{totalDays:0,count:0}}})
        const group = submissionMethodGroups.get(method)
        group.totalDays += days
        group.count += 1
        group.types[row.application_type].totalDays += days
        group.types[row.application_type].count += 1
      })
      setSubmissionMethodStats([...submissionMethodGroups.values()].map(group=>({...group,average:group.totalDays/group.count,types:Object.fromEntries(Object.entries(group.types).map(([type,value])=>[type,{...value,average:value.count?value.totalDays/value.count:null}]))})).sort((a,b)=>b.count-a.count))
      const profileNames = new Map((profilesResult.data || []).map(profile=>[String(profile.id),String(profile.full_name || profile.display_name || "Unnamed user")]))
      const submittedByGroups = new Map()
      snapshotRows.forEach(row => {
        const submitted = new Date(String(row.submitted_at).slice(0,10) + "T00:00:00Z")
        const received = new Date(String(row.export_mpan_received_at).slice(0,10) + "T00:00:00Z")
        const days = (received.getTime() - submitted.getTime()) / 86400000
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
      const monthlySubmissionGroups = new Map()
      const monthlyPeople = new Map()
      allAppRows.forEach(row => {
        if (!row.submitted_at) return
        const month = String(row.submitted_at).slice(0,7)
        const id = row.submitted_by ? String(row.submitted_by) : "unassigned"
        const name = row.submitted_by ? (profileNames.get(id) || "Unknown user") : "Not assigned"
        monthlyPeople.set(id, name)
        if (!monthlySubmissionGroups.has(month)) monthlySubmissionGroups.set(month, new Map())
        const people = monthlySubmissionGroups.get(month)
        people.set(id, (people.get(id) || 0) + 1)
      })
      setMonthlySubmittedByStats({
        months: [...monthlySubmissionGroups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([month,people])=>({month,counts:Object.fromEntries(people)})),
        people: [...monthlyPeople.entries()].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name))
      })
      // Volume is counted independently by its selected date. Turnaround averages
      // still require both dates and a non-negative duration.
      const turnaroundByMonth = { submitted: new Map(), received: new Map() }
      allAppRows.forEach(row => {
        if (!["G98","G99"].includes(row.application_type)) return
        const submittedDate = row.submitted_at ? String(row.submitted_at).slice(0,10) : ""
        const receivedDate = row.export_mpan_received_at ? String(row.export_mpan_received_at).slice(0,10) : ""
        const submitted = submittedDate ? new Date(submittedDate + "T00:00:00Z") : null
        const received = receivedDate ? new Date(receivedDate + "T00:00:00Z") : null
        const days = submitted && received ? (received.getTime() - submitted.getTime()) / 86400000 : null
        const validTurnaround = Number.isFinite(days) && days >= 0
        const method = String(row.submission_method || "").trim().toLowerCase()
        const methodKey = method === "portal" ? "Portal" : method === "email" ? "Email" : null
        const personId = row.submitted_by ? String(row.submitted_by) : "unassigned"
        const personName = row.submitted_by ? (profileNames.get(personId) || "Unknown user") : "Not assigned"
        ;[["submitted",submittedDate],["received",receivedDate]].forEach(([basis,date])=>{
          if (!date) return
          const month = date.slice(0,7)
          const map = turnaroundByMonth[basis]
          if (!map.has(month)) map.set(month,{
            month,
            G98:{total:0,count:0,volume:0},G99:{total:0,count:0,volume:0},
            Portal:{total:0,count:0,volume:0},Email:{total:0,count:0,volume:0},
            people:{}
          })
          const group = map.get(month)
          const typeGroup = group[row.application_type]
          typeGroup.volume += 1
          if (validTurnaround) { typeGroup.total += days; typeGroup.count += 1 }
          if (!group.people[personId]) group.people[personId] = {name:personName,total:0,count:0,volume:0}
          group.people[personId].volume += 1
          if (validTurnaround) {
            group.people[personId].total += days
            group.people[personId].count += 1
          }
          if (methodKey) {
            group[methodKey].volume += 1
            if (validTurnaround) {
              group[methodKey].total += days
              group[methodKey].count += 1
            }
          }
        })
      })
      const formatTurnaroundMonths = map => [...map.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(group=>({
        month:group.month,
        G98:group.G98.count ? group.G98.total/group.G98.count : null,
        G99:group.G99.count ? group.G99.total/group.G99.count : null,
        G98Count:group.G98.volume,
        G99Count:group.G99.volume,
        Portal:group.Portal.count ? group.Portal.total/group.Portal.count : null,
        Email:group.Email.count ? group.Email.total/group.Email.count : null,
        PortalCount:group.Portal.volume,
        EmailCount:group.Email.volume,
        people:Object.fromEntries(Object.entries(group.people).map(([id,p])=>[id,{name:p.name,average:p.count?p.total/p.count:null,count:p.volume}]))
      }))
      setMonthlyTurnaroundStats({
        submitted:formatTurnaroundMonths(turnaroundByMonth.submitted),
        received:formatTurnaroundMonths(turnaroundByMonth.received)
      })
      const dealIds = [...new Set(allAppRows.map(row=>row.deal_id).filter(Boolean))]
      let linkedDeals = []
      if (dealIds.length) {
        const { data, error: dealsError } = await supabase.from("deals")
          .select("id,contract_number,customer_name,address,postcode,product,pipedrive_stage,sale_date,mpan,dno_provider,dno_application_type,net_value,mcs_handover_pack_sent_date")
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
      const duplicateGroups = new Map()
      appRows.forEach(row => {
        const deal = row.deals || {}
        ;[["Import",row.import_mpan],["Export",row.export_mpan]].forEach(([type,value]) => {
          const mpan = String(value || "").replace(/\s/g,"").trim()
          if (!/^\d{13}$/.test(mpan)) return
          const key = type + "|" + mpan
          if (!duplicateGroups.has(key)) duplicateGroups.set(key,{type,mpan,applications:[]})
          duplicateGroups.get(key).applications.push({id:row.id,contract:deal.contract_number || "No contract",customer:deal.customer_name || "Unknown customer",postcode:deal.postcode || "—",application:row})
        })
      })
      setDuplicateMpanRows([...duplicateGroups.values()].filter(group=>group.applications.length>1).sort((a,b)=>a.type.localeCompare(b.type)||a.mpan.localeCompare(b.mpan)))
      setOpenPage(0); setCompletePage(0); setMissingPage(0)
    } catch (e) {
      setError(e.message || "Unable to load DNO applications.")
      setOpenRows([]); setCompleteRows([]); setApprovedMissingRows([]); setMissingRows([]); setDuplicateMpanRows([])
    } finally { setLoading(false) }
  },[refreshKey])

  useEffect(()=>{load()},[load])

  const openSubmittedByOptions = useMemo(()=>{
    const names = new Map(profiles.map(profile=>[String(profile.id),String(profile.full_name || profile.display_name || "Unnamed user")]))
    const ids = [...new Set(openRows.map(row=>row.submitted_by ? String(row.submitted_by) : "unassigned"))]
    return ids.map(id=>({id,name:id==="unassigned"?"Not assigned":names.get(id)||"Unknown user"})).sort((a,b)=>a.name.localeCompare(b.name))
  },[openRows,profiles])

  const filteredOpen = useMemo(()=>{
    const term=openSearch.trim().toLowerCase()
    return openRows.filter(row=>{
      const d=row.deals || {}
      const matchesSearch = !term || [d.customer_name,d.postcode,d.contract_number,row.dno_reference,row.dno_provider,row.application_type,row.status].some(v=>clean(v).toLowerCase().includes(term))
      const matchesStatus = openStatusFilter === "All statuses" || row.status === openStatusFilter
      const matchesType = openTypeFilter === "All types" || String(row.application_type || "").toUpperCase() === openTypeFilter
      const submitterId = row.submitted_by ? String(row.submitted_by) : "unassigned"
      const matchesSubmitter = openSubmittedByFilter === "All submitters" || submitterId === openSubmittedByFilter
      const now = new Date()
      const today = [now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-")
      const checkedToday = row.checked_at && String(row.checked_at).slice(0,10) === today
      const matchesCheckedDate = !hideCheckedToday || !checkedToday
      return matchesSearch && matchesStatus && matchesType && matchesSubmitter && matchesCheckedDate
    }).sort((a,b)=>{
      // Keep applications without a submitted date at the top, then newest first.
      const dateA = a.submitted_at ? new Date(a.submitted_at).getTime() : null
      const dateB = b.submitted_at ? new Date(b.submitted_at).getTime() : null
      if (dateA === null && dateB === null) return 0
      if (dateA === null) return -1
      if (dateB === null) return 1
      return dateB - dateA
    })
  },[openRows,openSearch,openStatusFilter,openTypeFilter,openSubmittedByFilter,hideCheckedToday])

  const filteredComplete = useMemo(()=>{
    const term=completeSearch.trim().toLowerCase()
    return completeRows.filter(row=>{
      const d=row.deals || {}
      if(hideMcsHandoverSent && d.mcs_handover_pack_sent_date) return false
      return !term || [d.customer_name,d.postcode,d.contract_number,row.dno_reference,row.dno_provider,row.application_type,row.status].some(v=>clean(v).toLowerCase().includes(term))
    })
  },[completeRows,completeSearch,hideMcsHandoverSent])

  const filteredMissing = useMemo(()=>{
    let eligible = missingRows
    if(includeCompletedDeals) eligible = eligible.filter(d=>!!d.installation_completion_date)
    if(includeInstallationStartDeals) {
      const now = new Date()
      const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`
      eligible = eligible.filter(d => d.installation_start_date && String(d.installation_start_date).slice(0,10) < today)
    }
    const term=missingSearch.trim().toLowerCase()
    return eligible.filter(d=>!term || [d.customer_name,d.postcode,d.contract_number,d.dno_provider,d.pipedrive_stage,d.mpan].some(v=>clean(v).toLowerCase().includes(term)))
      .sort((a,b)=>{
        const dateA = a.installation_completion_date ? new Date(a.installation_completion_date).getTime() : null
        const dateB = b.installation_completion_date ? new Date(b.installation_completion_date).getTime() : null
        if (dateA === null && dateB === null) return 0
        if (dateA === null) return 1
        if (dateB === null) return -1
        return dateA - dateB
      })
  },[missingRows,missingSearch,includeCompletedDeals,includeInstallationStartDeals])

  const approvedSubmittedByOptions = useMemo(()=>{
    const names = new Map(profiles.map(profile=>[String(profile.id),String(profile.full_name || profile.display_name || "Unnamed user")]))
    const ids = [...new Set(approvedMissingRows.map(row=>row.submitted_by ? String(row.submitted_by) : "unassigned"))]
    return ids.map(id=>({id,name:id==="unassigned"?"Not assigned":names.get(id)||"Unknown user"})).sort((a,b)=>a.name.localeCompare(b.name))
  },[approvedMissingRows,profiles])

  const filteredApprovedMissing = useMemo(()=>{
    const term=missingSearch.trim().toLowerCase()
    return approvedMissingRows.filter(row=>{
      const d=row.deals || {}
      const submitterId=row.submitted_by ? String(row.submitted_by) : "unassigned"
      const submitterName=approvedSubmittedByOptions.find(option=>option.id===submitterId)?.name || "Unknown user"
      const matchesSearch=!term || [d.customer_name,d.postcode,d.contract_number,row.dno_reference,row.dno_provider,row.application_type,submitterName,...missingApplicationFields(row)].some(v=>clean(v).toLowerCase().includes(term))
      const matchesType=approvedTypeFilter==="All types" || String(row.application_type||"").toUpperCase()===approvedTypeFilter
      const matchesSubmitter=approvedSubmittedByFilter==="All submitters" || submitterId===approvedSubmittedByFilter
      return matchesSearch && matchesType && matchesSubmitter
    }).sort((a,b)=>{
      // Show applications needing the fewest corrections first. Keep the
      // existing newest-sale-first order when two applications need the same
      // number of fields.
      const missingDifference = missingApplicationFields(a).length - missingApplicationFields(b).length
      if (missingDifference !== 0) return missingDifference
      const dateA=a.deals?.sale_date
      const dateB=b.deals?.sale_date
      if(!dateA && !dateB) return 0
      if(!dateA) return 1
      if(!dateB) return -1
      return new Date(dateB).getTime()-new Date(dateA).getTime()
    })
  },[approvedMissingRows,missingSearch,approvedTypeFilter,approvedSubmittedByFilter,approvedSubmittedByOptions])

  const currentRows = tab==="open" ? filteredOpen : tab==="complete" ? filteredComplete : tab==="approvedMissing" ? filteredApprovedMissing : filteredMissing
  const currentPage = tab==="open" ? openPage : tab==="complete" ? completePage : missingPage
  const setCurrentPage = tab==="open" ? setOpenPage : tab==="complete" || tab==="approvedMissing" ? setCompletePage : setMissingPage
  const totalPages = Math.max(1,Math.ceil(currentRows.length/PAGE_SIZE))
  const visibleRows = currentRows.slice(currentPage*PAGE_SIZE,(currentPage+1)*PAGE_SIZE)

  const exportOpenApplications = () => {
    const headers = [
      "Customer","Contract","Postcode","Application type","DNO provider","Import MPAN",
      "Export MPAN","DNO reference","Status","Submitted date","Submission method",
      "Submitted by","Checked date","Deal stage"
    ]
    const profileNames = new Map(profiles.map(profile => [String(profile.id), String(profile.full_name || profile.display_name || "Unnamed user")]))
    const csvCell = value => { const text = value == null ? "" : String(value); return '"' + text.replace(/"/g, '""') + '"' }
    const rows = filteredOpen.map(row => {
      const deal = row.deals || {}
      return [deal.customer_name, deal.contract_number, deal.postcode, row.application_type,
        row.dno_provider || deal.dno_provider, row.import_mpan || deal.mpan, row.export_mpan,
        row.dno_reference, row.status, row.submitted_at ? String(row.submitted_at).slice(0,10) : "",
        row.submission_method, row.submitted_by ? (profileNames.get(String(row.submitted_by)) || "Unknown user") : "Not assigned",
        row.checked_at ? String(row.checked_at).slice(0,10) : "", deal.pipedrive_stage]
    })
    const csv = [headers, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n")
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "DNO-open-applications-" + new Date().toISOString().slice(0,10) + ".csv"
    document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url)
  }
  const updateMissingDnoProviders = async () => {
    const candidates = approvedMissingRows.filter(row => {
      const applicationProvider = clean(row.dno_provider)
      const dealProvider = clean(row.deals?.dno_provider)
      const mpan = row.import_mpan || row.deals?.mpan
      return !applicationProvider && !dealProvider && Boolean(clean(mpan))
    })
    if (!candidates.length) {
      setDnoProviderUpdateMessage("No applications with an import MPAN and an empty DNO provider were found.")
      return
    }
    setUpdatingDnoProviders(true)
    setDnoProviderUpdateMessage("")
    let updated = 0
    let skipped = 0
    try {
      for (const row of candidates) {
        const mpan = row.import_mpan || row.deals?.mpan
        const provider = dnoProviderFromMpan(mpan)
        if (!provider || provider.startsWith("Unrecognised distributor ID")) {
          skipped += 1
          continue
        }
        const { error: appError } = await supabase.from("dno_applications")
          .update({ dno_provider: provider, updated_at: new Date().toISOString() })
          .eq("id", row.id)
        if (appError) throw appError
        if (row.deal_id) {
          const { error: dealError } = await supabase.from("deals")
            .update({ dno_provider: provider, updated_at: new Date().toISOString() })
            .eq("id", row.deal_id)
            .or("dno_provider.is.null,dno_provider.eq.")
          if (dealError) throw dealError
        }
        updated += 1
      }
      setDnoProviderUpdateMessage(`Updated ${updated} DNO provider${updated===1?"":"s"}${skipped?`; skipped ${skipped} with unrecognised MPAN distributor IDs`:""}.`)
      await load()
    } catch (e) {
      setDnoProviderUpdateMessage("Update stopped: " + (e.message || "Unable to update DNO providers."))
    } finally {
      setUpdatingDnoProviders(false)
    }
  }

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
      status: "Submitted",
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
      status: row.status || "Submitted",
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
        export_mpan_received_at: applicationForm.export_mpan_received_at || null,
        checked_at: new Date().toISOString()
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
      if (EXCLUDED_APPLICATION_STATUSES.includes(String(payload.status || "").trim())) {
        setOpenRows(rows=>rows.filter(row=>row.id!==editingApplication.id))
        setCompleteRows(rows=>rows.filter(row=>row.id!==editingApplication.id))
        setApprovedMissingRows(rows=>rows.filter(row=>row.id!==editingApplication.id))
      } else {
        setOpenRows(rows => COMPLETE_STATUSES.includes(payload.status) ? rows.filter(row=>row.id!==editingApplication.id) : OPEN_STATUSES.includes(payload.status) ? (rows.some(row=>row.id===editingApplication.id)?rows.map(row=>row.id===editingApplication.id?updatedRow:row):[updatedRow,...rows]) : rows)
        setCompleteRows(rows => OPEN_STATUSES.includes(payload.status) ? rows.filter(row=>row.id!==editingApplication.id) : COMPLETE_STATUSES.includes(payload.status) ? (rows.some(row=>row.id===editingApplication.id)?rows.map(row=>row.id===editingApplication.id?updatedRow:row):[updatedRow,...rows]) : rows)
        setApprovedMissingRows(rows => payload.status === "Approved" && missingApplicationFields(updatedRow).length > 0 ? (rows.some(row=>row.id===editingApplication.id)?rows.map(row=>row.id===editingApplication.id?updatedRow:row):[updatedRow,...rows]) : rows.filter(row=>row.id!==editingApplication.id))
      }
      setEditingApplication(null)
      setRefreshKey(v=>v+1)
    } catch (e) {
      setError(e.message || "Unable to save DNO application.")
    } finally {
      setSavingApplication(false)
    }
  }

  const markApplicationChecked = async () => {
    if (!editingApplication) return
    const checkedAt = new Date().toISOString()
    setSavingApplication(true)
    setError("")
    try {
      const { error: updateError } = await supabase.from("dno_applications")
        .update({ checked_at: checkedAt, updated_at: new Date().toISOString() })
        .eq("id", editingApplication.id)
      if (updateError) throw updateError
      const updateRows = rows => rows.map(row => row.id === editingApplication.id ? { ...row, checked_at: checkedAt } : row)
      setOpenRows(updateRows)
      setCompleteRows(updateRows)
      setApprovedMissingRows(updateRows)
      setEditingApplication(row => row ? { ...row, checked_at: checkedAt } : row)
    } catch (e) {
      setError(e.message || "Unable to mark this application as checked.")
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
    <div style={{display:"flex",gap:6,borderBottom:"1px solid #e5eaf0",marginBottom:14}}>
      {[["missing","Deals without applications",missingRows.filter(deal=>Boolean(deal.installation_completion_date)).length],["open","Open Applications",openRows.length],["approvedMissing","Approved – Information Missing",approvedMissingRows.length],["duplicates","Duplicate MPANs",duplicateMpanRows.length],["complete","Complete Applications",completeRows.length],["breakdown","Breakdown",null],["missingMcs","Missing MCS Handover",solarMissingMcsRows.length]].map(([key,label,count])=><button key={key} onClick={()=>setTab(key)} style={{border:0,borderBottom:tab===key?"3px solid #175cd3":"3px solid transparent",background:"transparent",padding:"12px 14px",fontSize:12,fontWeight:700,color:tab===key?"#175cd3":"#667085",cursor:"pointer"}}>{label}{count!==null&&<span style={{marginLeft:7,background:key==="approvedMissing"||key==="duplicates"?"#b42318":key==="complete"?"#166534":"#173f73",color:"#fff",borderRadius:20,padding:"2px 7px",display:"inline-block",minWidth:22,textAlign:"center",fontVariantNumeric:"tabular-nums"}}>{count}</span>}</button>)}
    </div>
    {tab==="duplicates" && <div style={cardStyle}>
      <div style={{padding:14,borderBottom:"1px solid #edf0f4"}}>
        <div style={{fontSize:15,fontWeight:800,color:"#1d2939"}}>Duplicate MPAN numbers</div>
        <div style={{fontSize:11,color:"#667085",marginTop:4}}>Repeated 13-digit Import and Export MPANs across DNO applications. Placeholder values are excluded.</div>
      </div>
      {loading?<div style={{padding:18,color:"#667085",fontSize:12}}>Checking MPANs…</div>:duplicateMpanRows.length===0?<div style={{padding:24,textAlign:"center",color:"#667085",fontSize:12}}>No duplicate Import or Export MPAN numbers found.</div>:<div style={{overflowX:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
          <thead><tr style={{background:"#f8fafc",color:"#667085",textAlign:"left"}}>
            {["Type","MPAN number","Occurrences","Contract","Customer","Postcode",""].map(label=><th key={label} style={{padding:"10px 12px",fontSize:10,fontWeight:800,whiteSpace:"nowrap"}}>{label}</th>)}
          </tr></thead>
          <tbody>{duplicateMpanRows.flatMap(group=>group.applications.map((app,index)=><tr key={group.type+"-"+group.mpan+"-"+app.id} style={{borderTop:"1px solid #edf0f4",background:index===0?"#fff":"#fcfdff"}}>
            {index===0?<><td rowSpan={group.applications.length} style={{padding:"10px 12px",fontWeight:800,color:group.type==="Import"?"#2458b8":"#16803c",verticalAlign:"top"}}>{group.type}</td><td rowSpan={group.applications.length} style={{padding:"10px 12px",fontWeight:800,fontVariantNumeric:"tabular-nums",verticalAlign:"top"}}>{group.mpan}</td><td rowSpan={group.applications.length} style={{padding:"10px 12px",verticalAlign:"top"}}><span style={{background:"#fff1f0",color:"#b42318",padding:"3px 8px",borderRadius:20,fontWeight:800}}>{group.applications.length}</span></td></>:null}
            <td style={{padding:"10px 12px",fontWeight:700}}>{app.contract}</td><td style={{padding:"10px 12px"}}>{app.customer}</td><td style={{padding:"10px 12px",whiteSpace:"nowrap"}}>{app.postcode}</td><td style={{padding:"8px 12px"}}><button type="button" onClick={()=>editApplication(app.application)} style={{...buttonStyle,padding:"6px 9px",background:"#eff6ff",color:"#175cd3"}}>Edit application</button></td>
          </tr>))}</tbody>
        </table>
      </div>}
    </div>}
    {tab==="breakdown" && (
    <>
    <div style={{display:"grid",gridTemplateColumns:"minmax(0,3fr) minmax(0,7fr)",gap:16,alignItems:"stretch",marginBottom:16}}>
    <div style={{...cardStyle,padding:18,marginBottom:0,minWidth:0,display:"flex",flexDirection:"column",alignItems:"center"}}>
      <div style={{fontSize:16,fontWeight:800,color:"#1d2939"}}>Solar deal DNO application status</div>
      <div style={{fontSize:11,color:"#667085",marginTop:3,marginBottom:16}}>All solar deals sold from 2025 onwards, excluding Customer Cancelled and Decline stages. Each deal is counted once.</div>
      {loading?<div style={{padding:20,fontSize:11,color:"#667085"}}>Loading solar deal status…</div>:<div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:12,width:"100%"}}>
        <div style={{width:220,height:220,flex:"0 0 220px",position:"relative",margin:"0 auto"}}>
          <svg viewBox="0 0 220 220" width="220" height="220" role="img" aria-label="Pie chart of solar deal DNO application status">
            {(()=>{
              const values=[solarDealStatusBreakdown.noApplication,solarDealStatusBreakdown.submitted,solarDealStatusBreakdown.approved]
              const colors=["#d97706","#2563eb","#16a34a"]
              const total=solarDealStatusBreakdown.total
              if(!total) return <circle cx="110" cy="110" r="82" fill="none" stroke="#e5e7eb" strokeWidth="34"/>
              let angle=-Math.PI/2
              return values.map((value,index)=>{
                const next=angle+(value/total)*Math.PI*2
                const path=pieSlicePath(110,110,82,angle,next)
                angle=next
                return <path key={index} d={path} fill={colors[index]} stroke="#fff" strokeWidth="2"/>
              })
            })()}
            <circle cx="110" cy="110" r="48" fill="#fff"/>
            <text x="110" y="105" textAnchor="middle" fontSize="25" fontWeight="850" fill="#1d2939">{solarDealStatusBreakdown.total}</text>
            <text x="110" y="124" textAnchor="middle" fontSize="10" fill="#667085">Solar deals</text>
          </svg>
        </div>
        <div style={{display:"flex",flexWrap:"wrap",justifyContent:"center",gap:"8px 22px",width:"100%"}}>
          {[
            {label:"No application",value:solarDealStatusBreakdown.noApplication,color:"#d97706"},
            {label:"Submitted",value:solarDealStatusBreakdown.submitted,color:"#2563eb"},
            {label:"Approved",value:solarDealStatusBreakdown.approved,color:"#16a34a"}
          ].map(item=>{
            const percentage=solarDealStatusBreakdown.total?item.value/solarDealStatusBreakdown.total*100:0
            return <div key={item.label} style={{display:"flex",alignItems:"center",gap:8}}>
              <div style={{display:"flex",alignItems:"center",gap:9,minWidth:0}}>
                <span style={{width:11,height:11,borderRadius:3,background:item.color,flex:"0 0 11px"}}/>
                <span style={{fontSize:12,fontWeight:700,color:"#344054"}}>{item.label}</span>
              </div>
              <div style={{fontSize:12,fontWeight:800,color:"#1d2939",whiteSpace:"nowrap"}}>{item.value.toLocaleString("en-GB")} <span style={{fontWeight:600,color:"#667085"}}>({percentage.toFixed(1)}%)</span></div>
            </div>
          })}
        </div>
      </div>}
    </div>
      <div style={{marginTop:0,minWidth:0,minHeight:0,border:"1px solid #e8edf3",borderRadius:9,padding:16,background:"#fff",display:"flex",flexDirection:"column",height:"100%",boxSizing:"border-box"}}>
        <div style={{fontSize:15,fontWeight:800,color:"#1d2939"}}>{turnaroundMetric==="volume"?"Application volume by month":"Average turnaround by month"}</div>
        <div style={{fontSize:11,color:"#667085",marginTop:3,marginBottom:12}}>{turnaroundMetric==="volume"?"Number of applications by the selected month.":"Average days between submission and Export MPAN received, grouped by the selected date."} Switch between date basis and application type or submission method.</div>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:12}}>
          <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
            <div style={{display:"inline-flex",gap:4,padding:3,background:"#f2f4f7",borderRadius:8}}>
              <button onClick={()=>setTurnaroundDateBasis("submitted")} style={{border:0,borderRadius:6,padding:"6px 10px",fontSize:10,fontWeight:750,cursor:"pointer",background:turnaroundDateBasis==="submitted"?"#fff":"transparent",color:turnaroundDateBasis==="submitted"?"#175cd3":"#667085",boxShadow:turnaroundDateBasis==="submitted"?"0 1px 2px #00000012":"none"}}>Submitted</button>
              <button onClick={()=>setTurnaroundDateBasis("received")} style={{border:0,borderRadius:6,padding:"6px 10px",fontSize:10,fontWeight:750,cursor:"pointer",background:turnaroundDateBasis==="received"?"#fff":"transparent",color:turnaroundDateBasis==="received"?"#175cd3":"#667085",boxShadow:turnaroundDateBasis==="received"?"0 1px 2px #00000012":"none"}}>Export Received</button>
            </div>
          </div>
          <div style={{display:"inline-flex",gap:4,padding:3,background:"#f2f4f7",borderRadius:8}}>
            <button onClick={()=>setTurnaroundBreakdown("type")} style={{border:0,borderRadius:6,padding:"6px 10px",fontSize:10,fontWeight:750,cursor:"pointer",background:turnaroundBreakdown==="type"?"#fff":"transparent",color:turnaroundBreakdown==="type"?"#175cd3":"#667085",boxShadow:turnaroundBreakdown==="type"?"0 1px 2px #00000012":"none"}}>G98 / G99</button>
            <button onClick={()=>setTurnaroundBreakdown("method")} style={{border:0,borderRadius:6,padding:"6px 10px",fontSize:10,fontWeight:750,cursor:"pointer",background:turnaroundBreakdown==="method"?"#fff":"transparent",color:turnaroundBreakdown==="method"?"#175cd3":"#667085",boxShadow:turnaroundBreakdown==="method"?"0 1px 2px #00000012":"none"}}>Portal / Email</button>
            <button onClick={()=>setTurnaroundBreakdown("person")} style={{border:0,borderRadius:6,padding:"6px 10px",fontSize:10,fontWeight:750,cursor:"pointer",background:turnaroundBreakdown==="person"?"#fff":"transparent",color:turnaroundBreakdown==="person"?"#175cd3":"#667085",boxShadow:turnaroundBreakdown==="person"?"0 1px 2px #00000012":"none"}}>Submitted By</button>
          </div>
          <div style={{display:"inline-flex",gap:4,padding:3,background:"#f2f4f7",borderRadius:8}}>
            <button onClick={()=>setTurnaroundMetric("turnaround")} style={{border:0,borderRadius:6,padding:"6px 10px",fontSize:10,fontWeight:750,cursor:"pointer",background:turnaroundMetric==="turnaround"?"#fff":"transparent",color:turnaroundMetric==="turnaround"?"#175cd3":"#667085",boxShadow:turnaroundMetric==="turnaround"?"0 1px 2px #00000012":"none"}}>Turnaround</button>
            <button onClick={()=>setTurnaroundMetric("volume")} style={{border:0,borderRadius:6,padding:"6px 10px",fontSize:10,fontWeight:750,cursor:"pointer",background:turnaroundMetric==="volume"?"#fff":"transparent",color:turnaroundMetric==="volume"?"#175cd3":"#667085",boxShadow:turnaroundMetric==="volume"?"0 1px 2px #00000012":"none"}}>Volume</button>
          </div>
          <div style={{display:"flex",gap:18}}>
            {(turnaroundBreakdown==="type"?["G98","G99"]:turnaroundBreakdown==="method"?["Portal","Email"]:[...new Set((monthlyTurnaroundStats[turnaroundDateBasis]||[]).flatMap(item=>Object.keys(item.people||{})))].sort((a,b)=>{const rows=monthlyTurnaroundStats[turnaroundDateBasis]||[];return (rows.find(item=>item.people?.[a])?.people[a].name||a).localeCompare(rows.find(item=>item.people?.[b])?.people[b].name||b) })).map((name,index)=><span key={name} style={{display:"inline-flex",alignItems:"center",gap:6,fontSize:10,color:"#475467"}}><span style={{width:18,height:3,background:["#2563eb","#16a34a","#d97706","#7c3aed","#db2777","#0891b2","#64748b","#65a30d","#9333ea","#c2410c"][index%10],display:"inline-block"}}/>{turnaroundBreakdown==="person"?((monthlyTurnaroundStats[turnaroundDateBasis]||[]).find(item=>item.people?.[name])?.people[name].name||name):name}</span>)}
          </div>
        </div>
        {(monthlyTurnaroundStats[turnaroundDateBasis] || []).length===0?<div style={{padding:20,textAlign:"center",fontSize:11,color:"#98a2b3"}}>No completed applications with valid submission and Export MPAN received dates.</div>:<div style={{width:"100%",minWidth:0,overflow:"hidden",flex:1,display:"flex",flexDirection:"column",minHeight:0}}>
          {(() => {
            const chartStats=monthlyTurnaroundStats[turnaroundDateBasis] || []
            const chartW=Math.max(640,chartStats.length*58), chartH=300, left=42, right=16, top=14, bottom=42
            const plotW=chartW-left-right, plotH=chartH-top-bottom
            const personIds=[...new Set(chartStats.flatMap(item=>Object.keys(item.people||{})))].sort((a,b)=>{const an=chartStats.find(item=>item.people?.[a])?.people[a].name||a;const bn=chartStats.find(item=>item.people?.[b])?.people[b].name||b;return an.localeCompare(bn)})
            const series=turnaroundBreakdown==="type"?["G98","G99"]:turnaroundBreakdown==="method"?["Portal","Email"]:personIds
            const getValue=(item,name)=>turnaroundBreakdown==="person"?(turnaroundMetric==="volume"?(item.people?.[name]?.count||0):(item.people?.[name]?.average??null)):(turnaroundMetric==="volume"?(item[name+"Count"]||0):item[name])
            const values=turnaroundMetric==="volume"?chartStats.map(item=>series.reduce((sum,name)=>sum+getValue(item,name),0)):chartStats.flatMap(item=>series.map(name=>getValue(item,name))).filter(value=>value!==null)
            const maxValue=Math.max(10,Math.ceil(Math.max(0,...values)/10)*10)
            const x=index=>left+(chartStats.length===1?plotW/2:index*plotW/(chartStats.length-1))
            const y=value=>top+plotH-(value/maxValue)*plotH
            const metricLabel=turnaroundMetric==="volume"?"applications":"days"
            const points=type=>chartStats.map((item,index)=>item[type]===null?null:`${x(index)},${y(item[type])}`).filter(Boolean).join(" ")
            return <svg viewBox={`0 0 ${chartW} ${chartH}`} style={{width:"100%",minWidth:0,maxWidth:"100%",height:"100%",minHeight:260,flex:1,display:"block"}} preserveAspectRatio="none" role="img" aria-label={turnaroundMetric==="volume"?"Application volume by selected month":"Average turnaround in days by selected month"}>
              {Array.from({length:maxValue/10+1},(_,tick)=>tick*10).map(value=>{const yy=y(value);return <g key={value}><line x1={left} x2={chartW-right} y1={yy} y2={yy} stroke="#e8edf3" strokeWidth="1"/><text x={left-8} y={yy+3} textAnchor="end" fontSize="9" fill="#667085">{value}</text></g>})}
              {chartStats.map((item,index)=><text key={item.month} x={x(index)} y={chartH-14} textAnchor="middle" fontSize="9" fill="#667085">{new Date(item.month+"-01T00:00:00").toLocaleDateString("en-GB",{month:"short",year:"2-digit"})}</text>)}
              {turnaroundMetric==="volume" ? chartStats.map((item,index)=>{
                const counts=series.map(name=>getValue(item,name))
                const total=counts.reduce((sum,value)=>sum+value,0)
                const barWidth=Math.min(30,Math.max(12,plotW/Math.max(1,chartStats.length)*0.52))
                let accumulated=0
                return <g key={item.month}>
                  {series.map((name,seriesIndex)=>{
                    const count=counts[seriesIndex]
                    const previous=accumulated
                    accumulated+=count
                    if(!count) return null
                    const topY=y(accumulated)
                    const bottomY=y(previous)
                    const palette=["#2563eb","#16a34a","#d97706","#7c3aed","#db2777","#0891b2","#64748b","#65a30d","#9333ea","#c2410c"]
                    const color=palette[seriesIndex%palette.length]
                    return <g key={name}>
                      <rect x={x(index)-barWidth/2} y={topY} width={barWidth} height={Math.max(0,bottomY-topY)} rx="2" fill={color}>
                        <title>{turnaroundBreakdown==="person"?(item.people?.[name]?.name||name):name} · {item.month}: {count} applications</title>
                      </rect>
                      {count>=2&&<text x={x(index)} y={(topY+bottomY)/2+3} textAnchor="middle" fontSize="8" fontWeight="700" fill="#fff">{count}</text>}
                    </g>
                  })}
                  {total>0&&<text x={x(index)} y={y(total)-6} textAnchor="middle" fontSize="9" fontWeight="700" fill="#475467">{total}</text>}
                </g>
              }) : series.map((type,index)=>{
                const palette=["#2563eb","#16a34a","#d97706","#7c3aed","#db2777","#0891b2","#64748b","#65a30d","#9333ea","#c2410c"]
                const color=palette[index%palette.length]
                const pts=chartStats.map((item,i)=>{const value=getValue(item,type);const count=turnaroundBreakdown==="person"?(item.people?.[type]?.count||0):item[type+"Count"];return value===null?null:{x:x(i),y:y(value),value,count,month:item.month}})
                const segments=[]
                let current=[]
                pts.forEach(point=>{if(point)current.push(point);else if(current.length){segments.push(current);current=[]}})
                if(current.length)segments.push(current)
                return <g key={type}>{segments.map((segment,i)=><polyline key={i} points={segment.map(p=>p.x+","+p.y).join(" ")} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/>)}{pts.filter(Boolean).map(point=><g key={point.month}><circle cx={point.x} cy={point.y} r="3.5" fill={color}/><title>{turnaroundBreakdown==="person"?(chartStats.find(item=>item.people?.[type])?.people[type].name||type):type} · {point.month}: {point.value.toFixed(1)} days · n={point.count} applications</title><text x={point.x} y={point.y+(type==="G98"?15:-9)} textAnchor="middle" fontSize="8" fontWeight="700" fill={color}>n={point.count}</text></g>)}</g>
              })}
            </svg>
          })()}
        </div>}
      </div>
    </div>
    <div style={{...cardStyle,padding:18,marginBottom:16}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginBottom:14}}>
        <div>
          <div style={{fontSize:16,fontWeight:800,color:"#1d2939"}}>Application snapshot</div>
          <div style={{fontSize:11,color:"#667085",marginTop:3}}>Completed applications · Export MPAN received in 2026</div>
        </div>
        <div style={{fontSize:10,color:"#667085"}}>Average turnaround from submission to MPAN received</div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:12,marginBottom:18}}>
        {["G98","G99"].map(type=>{
          const stat=turnaroundPeriodStats.ytd?.[type]
          const accent=type==="G98"?"#2563eb":"#16a34a"
          return <div key={type} style={{border:"1px solid #e5eaf0",borderLeft:"4px solid "+accent,borderRadius:9,padding:"12px 14px",background:"#f8fafc"}}>
            <div style={{fontSize:12,fontWeight:800,color:accent}}>{type}</div>
            <div style={{display:"flex",alignItems:"baseline",gap:12,flexWrap:"wrap",marginTop:5}}>
              <div style={{fontSize:23,fontWeight:850,color:"#1d2939"}}>{loading?"—":stat?stat.count:0}<span style={{fontSize:11,fontWeight:600,color:"#667085",marginLeft:5}}>completed</span></div>
              <div style={{fontSize:14,fontWeight:750,color:"#344054"}}>{loading?"—":stat?stat.average.toFixed(1):"—"}<span style={{fontSize:10,fontWeight:600,color:"#667085",marginLeft:3}}>days average</span></div>
            </div>
          </div>
        })}
      </div>
      <div style={{border:"1px solid #e8edf3",borderRadius:9,overflowX:"auto"}}>
        {loading?<div style={{padding:14,fontSize:11,color:"#667085"}}>Loading application breakdown…</div>:<div style={{minWidth:650}}>
          <div style={{display:"grid",gridTemplateColumns:"minmax(340px,2.5fr) repeat(6,minmax(68px,0.7fr))",gap:4,padding:"10px 12px",background:"#f8fafc",fontSize:10,fontWeight:800,color:"#667085",alignItems:"center"}}>
            <div>Category</div><div>Total apps</div><div>Total avg</div><div style={{color:"#2563eb",borderLeft:"1px solid #dbe3ec",paddingLeft:10}}>G98 apps</div><div style={{color:"#2563eb"}}>G98 avg</div><div style={{color:"#16803c",borderLeft:"1px solid #dbe3ec",paddingLeft:10}}>G99 apps</div><div style={{color:"#16803c"}}>G99 avg</div>
          </div>
          {[
            {title:"DNO supplier",rows:dnoSupplierStats,key:"supplier"},
            {title:"Submitted by",rows:submittedByStats,key:"submitter"},
            {title:"Submission method",rows:submissionMethodStats,key:"method"}
          ].map(section=><div key={section.key}>
            <div style={{padding:"8px 12px",background:"#f1f5f9",borderTop:"1px solid #e8edf3",fontSize:11,fontWeight:800,color:"#344054"}}>{section.title}</div>
            {section.rows.length===0?<div style={{padding:"10px 12px",fontSize:11,color:"#98a2b3"}}>No completed applications to show.</div>:section.rows.map(item=>{
              const name=section.key==="supplier"?item.supplier:section.key==="submitter"?item.name:item.method
              return <div key={section.key==="supplier"?item.supplier:section.key==="submitter"?item.id:item.method} style={{display:"grid",gridTemplateColumns:"minmax(340px,2.5fr) repeat(6,minmax(68px,0.7fr))",gap:4,padding:"10px 12px",borderTop:"1px solid #edf0f4",alignItems:"center"}}>
                <div style={{fontSize:11,fontWeight:700,color:"#344054",overflowWrap:"anywhere"}}>{name}</div>
                <div style={{fontSize:12,fontWeight:800,color:"#344054"}}>{item.count}</div>
                <div>{Number.isFinite(item.average)?<span style={{display:"inline-flex",alignItems:"center",padding:"4px 8px",borderRadius:999,background:"#eaf0f8",color:"#344054",fontSize:10,fontWeight:800,whiteSpace:"nowrap"}}>{item.average.toFixed(1)}d avg</span>:<span style={{color:"#98a2b3"}}>—</span>}</div>
                {["G98","G99"].map(type=>{
                  const stat=item.types?.[type]||{count:0,average:null}
                  return <React.Fragment key={type}>
                    <div style={{fontSize:12,fontWeight:800,color:"#344054",...(type==="G98"||type==="G99"?{borderLeft:"1px solid #e2e8f0",paddingLeft:10}:{})}}>{stat.count}</div>
                    <div>{stat.count&&Number.isFinite(stat.average)?<span style={{display:"inline-flex",alignItems:"center",padding:"4px 8px",borderRadius:999,background:type==="G98"?"#eaf1ff":"#e8f7ee",color:type==="G98"?"#2458b8":"#167443",fontSize:10,fontWeight:800,whiteSpace:"nowrap"}}>{stat.average.toFixed(1)}d avg</span>:<span style={{fontSize:10,color:"#98a2b3"}}>—</span>}</div>
                  </React.Fragment>
                })}
              </div>
            })}
          </div>)}
        </div>}
      </div>
      </div>

    </>
    )}
    {tab==="missingMcs" && (() => {
      const term = solarMissingMcsSearch.trim().toLowerCase()
      const today = new Date().toISOString().slice(0,10)
      const rows = solarMissingMcsRows.filter(deal => {
        const matchesSearch = [deal.contract_number,deal.customer_name,deal.address,deal.postcode,deal.pipedrive_stage].some(value=>String(value||"").toLowerCase().includes(term))
        const hasPastInstallation = Boolean(deal.installation_start_date && String(deal.installation_start_date).slice(0,10) < today)
        return matchesSearch && (!pastInstallationOnly || hasPastInstallation)
      })
      const pageCount = Math.max(1,Math.ceil(rows.length/PAGE_SIZE))
      const pageRows = rows.slice(solarMissingMcsPage*PAGE_SIZE,(solarMissingMcsPage+1)*PAGE_SIZE)
      return <div style={cardStyle}>
        <div style={{padding:14,borderBottom:"1px solid #edf0f4",display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
          <div>
            <div style={{fontSize:15,fontWeight:800,color:"#1d2939"}}>Solar deals without an MCS handover pack date</div>
            <div style={{fontSize:11,color:"#667085",marginTop:4}}>Sold solar deals excluding Customer Cancelled and Decline stages. Shows deals missing either the handover date or sender.</div>
          </div>
          <div style={{fontSize:12,fontWeight:750,color:"#175cd3",background:"#eff6ff",padding:"6px 10px",borderRadius:20}}>{rows.length.toLocaleString("en-GB")} deals</div>
          <label style={{display:"inline-flex",alignItems:"center",gap:8,fontSize:11,fontWeight:650,color:"#344054",whiteSpace:"nowrap",cursor:"pointer"}}>
            <input type="checkbox" checked={pastInstallationOnly} onChange={e=>{setPastInstallationOnly(e.target.checked);setSolarMissingMcsPage(0)}}/>
            Only show past installation start dates
          </label>
          <div style={{position:"relative",maxWidth:420,flex:"1 1 280px"}}>
            <Search size={15} style={{position:"absolute",left:11,top:11,color:"#98a2b3"}}/>
            <input value={solarMissingMcsSearch} onChange={e=>{setSolarMissingMcsSearch(e.target.value);setSolarMissingMcsPage(0)}} placeholder="Search customer, postcode, contract or stage" style={{...inputStyle,paddingLeft:34}}/>
          </div>
        </div>
        {loading?<div style={{padding:20,color:"#667085",fontSize:12}}>Loading solar deals…</div>:pageRows.length===0?<div style={{padding:24,textAlign:"center",color:"#667085",fontSize:12}}>No solar deals without an MCS handover date found.</div>:<div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:12,minWidth:1180}}>
            <thead><tr style={{background:"#f8fafc",textAlign:"left",color:"#667085"}}>{["Customer / Contract","Address","Postcode","Sale date","Deal stage","MCS handover sent date","Sent by",""].map(h=><th key={h} style={{padding:"11px 12px",fontWeight:650,whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
            <tbody>{pageRows.map(deal=><tr key={deal.id} style={{borderTop:"1px solid #edf0f4"}}>
              <td style={{padding:"11px 12px"}}><strong>{deal.customer_name||"—"}</strong><div style={{fontSize:10,color:"#98a2b3"}}>{deal.contract_number||"—"}</div></td>
              <td style={{padding:"11px 12px"}}>{deal.address||"—"}</td>
              <td style={{padding:"11px 12px",whiteSpace:"nowrap"}}>{deal.postcode||"—"}</td>
              <td style={{padding:"11px 12px",whiteSpace:"nowrap"}}>{dateLabel(deal.sale_date)}</td>
              <td style={{padding:"11px 12px"}}>{deal.pipedrive_stage||"—"}</td>
              <td style={{padding:"11px 12px",minWidth:150}}>
                <input type="date" aria-label={`MCS handover sent date for ${deal.contract_number||deal.customer_name}`} value={deal.mcs_handover_pack_sent_date||""}
                  onChange={async e=>{
                    const value=e.target.value||null
                    const {error}=await supabase.from("deals").update({mcs_handover_pack_sent_date:value}).eq("id",deal.id)
                    if(error){setError(`Could not save MCS handover date for ${deal.contract_number||"deal"}: ${error.message}`);return}
                    setSolarMissingMcsRows(current=>current.map(row=>row.id===deal.id?{...row,mcs_handover_pack_sent_date:value}:row))
                  }} style={{...inputStyle,padding:"7px 8px",fontSize:11,minWidth:138}}/>
              </td>
              <td style={{padding:"11px 12px",minWidth:170}}>
                <select aria-label={`Person who sent MCS handover for ${deal.contract_number||deal.customer_name}`} value={deal.mcs_handover_pack_sent_by||""}
                  onChange={async e=>{
                    const value=e.target.value||null
                    const {error}=await supabase.from("deals").update({mcs_handover_pack_sent_by:value}).eq("id",deal.id)
                    if(error){setError(`Could not save MCS handover sender for ${deal.contract_number||"deal"}: ${error.message}`);return}
                    setSolarMissingMcsRows(current=>current.map(row=>row.id===deal.id?{...row,mcs_handover_pack_sent_by:value}:row))
                  }} style={{...inputStyle,padding:"7px 8px",fontSize:11,minWidth:155}}>
                  <option value="">Select sender</option>
                  {profiles.map(profile=><option key={profile.id} value={profile.id}>{profile.full_name||profile.display_name||profile.id}</option>)}
                </select>
              </td>
              <td style={{padding:"11px 12px"}}><button onClick={()=>onSelectDeal?.(deal)} style={{...buttonStyle,background:"#eff6ff",color:"#175cd3"}}>View deal</button></td>
            </tr>)}</tbody>
          </table>
        </div>}
        <div style={{padding:12,display:"flex",justifyContent:"space-between",alignItems:"center",fontSize:11,color:"#667085"}}>
          <span>Page {solarMissingMcsPage+1} of {pageCount}</span>
          <div style={{display:"flex",gap:6}}>
            <button disabled={solarMissingMcsPage===0} onClick={()=>setSolarMissingMcsPage(p=>Math.max(0,p-1))} style={{...buttonStyle,background:"#f8fafc",color:"#344054",opacity:solarMissingMcsPage===0?.45:1}}>Previous</button>
            <button disabled={solarMissingMcsPage>=pageCount-1} onClick={()=>setSolarMissingMcsPage(p=>Math.min(pageCount-1,p+1))} style={{...buttonStyle,background:"#f8fafc",color:"#344054",opacity:solarMissingMcsPage>=pageCount-1?.45:1}}>Next</button>
          </div>
        </div>
      </div>
    })()}
    {["missing","open","approvedMissing","complete"].includes(tab) && <div style={cardStyle}>
      <div style={{padding:14,borderBottom:"1px solid #edf0f4",display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
        <div style={{position:"relative",maxWidth:480,flex:"1 1 300px"}}>
          <Search size={15} style={{position:"absolute",left:11,top:11,color:"#98a2b3"}}/>
          <input value={tab==="open"?openSearch:tab==="complete"?completeSearch:missingSearch} onChange={e=>tab==="open"?setOpenSearch(e.target.value):tab==="complete"?setCompleteSearch(e.target.value):setMissingSearch(e.target.value)} placeholder={tab==="open"||tab==="complete"?"Search customer, postcode, DNO reference or type":"Search customer, postcode, contract or stage"} style={{...inputStyle,paddingLeft:34}}/>
        </div>
        {tab==="open" && <button type="button" onClick={exportOpenApplications} disabled={loading || filteredOpen.length===0} style={{...buttonStyle,background:"#175cd3",color:"#fff",opacity:loading || filteredOpen.length===0?.55:1,whiteSpace:"nowrap"}}><Download size={14}/> Export CSV ({filteredOpen.length})</button>}
        {tab==="open" && <select value={openStatusFilter} onChange={e=>{setOpenStatusFilter(e.target.value);setOpenPage(0)}} aria-label="Filter open applications by status" style={{padding:"10px 12px",border:"1px solid #d9e1e9",borderRadius:8,fontSize:12,background:"#fff",minWidth:170,color:"#344054"}}><option>All statuses</option>{OPEN_STATUSES.map(status=><option key={status} value={status}>{status}</option>)}</select>}
        {tab==="open" && <select value={openTypeFilter} onChange={e=>{setOpenTypeFilter(e.target.value);setOpenPage(0)}} aria-label="Filter open applications by G98 or G99" style={{padding:"10px 12px",border:"1px solid #d9e1e9",borderRadius:8,fontSize:12,background:"#fff",minWidth:160,color:"#344054"}}><option value="All types">All types ({openRows.length})</option><option value="G98">G98 ({openRows.filter(row=>String(row.application_type||"").toUpperCase()==="G98").length})</option><option value="G99">G99 ({openRows.filter(row=>String(row.application_type||"").toUpperCase()==="G99").length})</option></select>}
        {tab==="open" && <select value={openSubmittedByFilter} onChange={e=>{setOpenSubmittedByFilter(e.target.value);setOpenPage(0)}} aria-label="Filter open applications by submitter" style={{padding:"10px 12px",border:"1px solid #d9e1e9",borderRadius:8,fontSize:12,background:"#fff",minWidth:175,color:"#344054"}}><option value="All submitters">All submitted by ({openRows.length})</option>{openSubmittedByOptions.map(option=><option key={option.id} value={option.id}>{option.name} ({openRows.filter(row=>(row.submitted_by?String(row.submitted_by):"unassigned")===option.id).length})</option>)}</select>}
        {tab==="open" && <label style={{display:"inline-flex",alignItems:"center",gap:7,fontSize:11,fontWeight:650,color:"#344054",whiteSpace:"nowrap",cursor:"pointer"}}><input type="checkbox" checked={hideCheckedToday} onChange={e=>{setHideCheckedToday(e.target.checked);setOpenPage(0)}}/>Hide checked today</label>}
        {tab==="approvedMissing" && <>
          <select value={approvedTypeFilter} onChange={e=>{setApprovedTypeFilter(e.target.value);setCompletePage(0)}} aria-label="Filter approved applications by type" style={{padding:"10px 12px",border:"1px solid #d9e1e9",borderRadius:8,fontSize:12,background:"#fff",minWidth:135,color:"#344054"}}><option value="All types">All types ({approvedMissingRows.length})</option><option value="G98">G98 ({approvedMissingRows.filter(row=>String(row.application_type||"").toUpperCase()==="G98").length})</option><option value="G99">G99 ({approvedMissingRows.filter(row=>String(row.application_type||"").toUpperCase()==="G99").length})</option></select>
          <select value={approvedSubmittedByFilter} onChange={e=>{setApprovedSubmittedByFilter(e.target.value);setCompletePage(0)}} aria-label="Filter approved applications by submitter" style={{padding:"10px 12px",border:"1px solid #d9e1e9",borderRadius:8,fontSize:12,background:"#fff",minWidth:175,color:"#344054"}}><option value="All submitters">All submitted by ({approvedMissingRows.length})</option>{approvedSubmittedByOptions.map(option=><option key={option.id} value={option.id}>{option.name} ({approvedMissingRows.filter(row=>(row.submitted_by?String(row.submitted_by):"unassigned")===option.id).length})</option>)}</select>
          <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
          <button type="button" onClick={updateMissingDnoProviders} disabled={updatingDnoProviders} style={{...buttonStyle,background:"#175cd3",color:"#fff",opacity:updatingDnoProviders?.65:1}}>
            <Zap size={14}/>{updatingDnoProviders?"Updating providers…":"Update empty DNO providers"}
          </button>
          <span style={{fontSize:11,color:"#667085"}}>Uses the import MPAN to identify the distributor.</span>
          {dnoProviderUpdateMessage && <span style={{fontSize:11,color:dnoProviderUpdateMessage.startsWith("Update stopped")?"#b42318":"#167443"}}>{dnoProviderUpdateMessage}</span>}
          </div>
        </>}
        {tab==="complete" && <label style={{display:"inline-flex",alignItems:"center",gap:8,fontSize:12,fontWeight:650,color:"#344054",whiteSpace:"nowrap",cursor:"pointer"}}>
          <input type="checkbox" checked={hideMcsHandoverSent} onChange={e=>{setHideMcsHandoverSent(e.target.checked);setCompletePage(0)}}/>
          Hide jobs with MCS handover sent dates
        </label>}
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
            <thead><tr style={{background:"#f8fafc",textAlign:"left",color:"#667085"}}>{(tab==="approvedMissing" ? ["Customer / Contract","Postcode","Type","DNO provider","Missing information","Status","Submitted","Checked","Deal stage",""] : ["Customer / Contract","Postcode","Type","DNO provider","Export MPAN","DNO reference","Status","Submitted","Checked","Deal stage",""]).map(h=><th key={h} style={{padding:"11px 12px",fontWeight:650,whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
            <tbody>
              {loading?<tr><td colSpan="10" style={{padding:30,textAlign:"center",color:"#667085"}}>Loading applications…</td></tr>:
              visibleRows.length===0?<tr><td colSpan="10" style={{padding:34,textAlign:"center",color:"#667085"}}><FileText size={22} style={{display:"block",margin:"0 auto 8px",opacity:.5}}/>{tab==="open"?"No open applications found.":tab==="approvedMissing"?"No approved applications have missing information.":"No complete applications found."}</td></tr>:
              visibleRows.map(row=>{const d=row.deals||{};return <tr key={row.id} onClick={()=>editApplication(row)} style={{borderTop:"1px solid #edf0f4",cursor:"pointer"}}>
                <td style={{padding:"12px",fontWeight:650,color:"#1d2939"}}>{d.customer_name||"Unnamed customer"}<div style={{fontSize:10,color:"#98a2b3",marginTop:3}}>{d.contract_number||"No contract number"}</div></td>
                <td style={{padding:"12px"}}>{d.postcode||"—"}</td><td style={{padding:"12px"}}><span style={{background:row.application_type==="G98"?"#dcfce7":"#dbeafe",color:row.application_type==="G98"?"#166534":"#1d4ed8",padding:"4px 7px",borderRadius:5,fontWeight:700}}>{row.application_type}</span></td>
                <td style={{padding:"12px"}}>{row.dno_provider||d.dno_provider||"—"}</td>{tab==="approvedMissing" ? <td style={{padding:"12px",color:"#b54708",fontWeight:650}}>{missingApplicationFields(row).join(", ")}</td> : <><td style={{padding:"12px",fontFamily:"monospace"}}>{row.export_mpan||"—"}</td><td style={{padding:"12px"}}>{row.dno_reference||"—"}</td></>}
                <td style={{padding:"12px"}}><span style={{display:"inline-flex",alignItems:"center",padding:"4px 9px",borderRadius:999,fontSize:10,fontWeight:750,whiteSpace:"nowrap",background:row.status==="Draft"?"#f2f4f7":row.status==="Submitted"?"#ffedd5":row.status==="More Information Required"?"#fef3c7":row.status==="Approved"?"#dcfce7":"#fee4e2",color:row.status==="Draft"?"#475467":row.status==="Submitted"?"#c2410c":row.status==="More Information Required"?"#92400e":row.status==="Approved"?"#166534":"#b42318"}}>{row.status}</span></td><td style={{padding:"12px",whiteSpace:"nowrap"}}>{dateLabel(row.submitted_at)}</td><td style={{padding:"12px",whiteSpace:"nowrap",color:row.checked_at?"#344054":"#98a2b3"}}>{dateLabel(row.checked_at)}</td><td style={{padding:"12px"}}>{d.pipedrive_stage||"—"}</td>
                <td style={{padding:"12px"}}><button onClick={()=>editApplication(row)} style={{...buttonStyle,padding:"6px 8px",background:"#eff6ff",color:"#175cd3"}}>Edit application</button></td>
              </tr>})}
            </tbody>
          </> : <>
            <thead><tr style={{background:"#f8fafc",textAlign:"left",color:"#667085"}}>{["Customer / Contract","Postcode","DNO provider","Application type","Import MPAN","Installation start date","Completion date","Deal stage","G98 form",""].map(h=><th key={h} style={{padding:"11px 12px",fontWeight:650,whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
            <tbody>
              {loading?<tr><td colSpan="10" style={{padding:30,textAlign:"center",color:"#667085"}}>Loading solar deals…</td></tr>:
              visibleRows.length===0?<tr><td colSpan="10" style={{padding:34,textAlign:"center",color:"#667085"}}><Sun size={22} style={{display:"block",margin:"0 auto 8px",opacity:.5}}/>All matching solar deals currently have an application.</td></tr>:
              visibleRows.map(d=><tr key={d.id} style={{borderTop:"1px solid #edf0f4"}}>
                <td style={{padding:"12px",fontWeight:650,color:"#1d2939"}}>{d.customer_name||"Unnamed customer"}<div style={{fontSize:10,color:"#98a2b3",marginTop:3}}>{d.contract_number||"No contract number"}</div></td>
                <td style={{padding:"12px"}}>{d.postcode||"—"}</td><td style={{padding:"12px"}}>{d.dno_provider||"—"}</td>
                <td onClick={e=>e.stopPropagation()} style={{padding:7,borderBottom:"1px solid #edf1f5",fontSize:11,whiteSpace:"nowrap"}}>{d.dno_application_type ? <span style={{display:"inline-block",padding:"4px 8px",borderRadius:5,fontWeight:700,background:d.dno_application_type==="G98"?"#dcfce7":"#dbeafe",color:d.dno_application_type==="G98"?"#166534":"#1d4ed8"}}>{d.dno_application_type}</span> : <select aria-label={`Set DNO application type for ${d.customer_name || d.contract_number}`} defaultValue="" onChange={e=>{if(e.target.value) saveApplicationType(d.id,e.target.value)}} disabled={!!saving[`${d.id}:dno_application_type`]} style={{padding:"6px 8px",border:"1px solid #d9e1e9",borderRadius:6,fontSize:11,background:"#fff",minWidth:100}}><option value="" disabled>Select type</option><option value="G98">G98</option><option value="G99">G99</option></select>}</td><td style={{padding:"12px",fontFamily:"monospace"}}>{d.mpan||"—"}</td>
                <td style={{padding:"12px",whiteSpace:"nowrap"}}>{dateLabel(d.installation_start_date)}</td><td style={{padding:"12px",whiteSpace:"nowrap"}}>{dateLabel(d.installation_completion_date)}</td><td style={{padding:"12px"}}>{d.pipedrive_stage||"—"}</td>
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
          <div><div style={{fontSize:10,fontWeight:800,letterSpacing:".1em",color:"#64748b"}}>{creatingDeal?"NEW DNO APPLICATION":"DNO APPLICATION"}</div><h2 style={{margin:"4px 0 0",fontSize:20,color:"#172033"}}>{creatingDeal?.customer_name || editingApplication?.deals?.customer_name || "Application details"}</h2><div style={{fontSize:12,color:"#667085",display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}><span>{creatingDeal?.contract_number || editingApplication?.deals?.contract_number || ""}</span>{(creatingDeal?.postcode || editingApplication?.deals?.postcode) && <span style={{color:"#475467"}}>· {creatingDeal?.postcode || editingApplication?.deals?.postcode}</span>}</div></div>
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
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>Status<select value={applicationForm.status} onChange={e=>setApplicationForm(f=>({...f,status:e.target.value}))} style={inputStyle}><option>Submitted</option><option>Approved</option><option>Rejected</option><option>More Information Required</option><option>Superseded</option></select></label>
              <label style={{fontSize:12,fontWeight:650,color:"#344054"}}>Export MPAN received<input type="date" value={applicationForm.export_mpan_received_at} onChange={e=>setApplicationForm(f=>({...f,export_mpan_received_at:e.target.value}))} style={inputStyle}/></label>
            </div>
          </section>
        </div>
        <div style={{padding:"14px 22px",borderTop:"1px solid #e5eaf0",display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap"}}>
          <div style={{display:"flex",alignItems:"center",gap:10}}>
            {editingApplication && <><span style={{fontSize:11,color:"#667085"}}>Checked: {dateLabel(editingApplication.checked_at)}</span><button onClick={markApplicationChecked} disabled={savingApplication} style={{...buttonStyle,background:"#e8f7ee",color:"#167443"}}>{savingApplication?"Saving…":editingApplication.checked_at?"Update checked date":"Mark as Checked"}</button></>}
          </div>
          <button onClick={()=>{setEditingApplication(null);setCreatingDeal(null)}} disabled={savingApplication} style={{...buttonStyle,background:"#f2f4f7",color:"#344054"}}>Cancel</button>
          <button onClick={creatingDeal?saveCreatedApplication:saveEditedApplication} disabled={savingApplication} style={{...buttonStyle,background:"#175cd3",color:"#fff"}}>{savingApplication?"Saving…":creatingDeal?"Create application":"Save changes"}</button>
        </div>
      </div>
    </div>}
  </section>
}