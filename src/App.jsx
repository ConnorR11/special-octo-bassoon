import React, { useEffect, useState } from "react"
import { supabase } from "./lib/supabase"
import EPVSCalculator from "./EPVSCalculator"
import Sidebar from "./components/Sidebar"
import Header from "./components/Header"
import FitSheet from "./FitSheet"
import Dashboard from "./pages/Dashboard"
import GlobalResults from "./pages/GlobalResults"
import SalesPerformance from "./pages/SalesPerformance"
import InstallationsPerformance from "./pages/InstallationsPerformance"
import Installations from "./pages/Installations"
import MarketingTV from "./pages/MarketingTV"
import MarketingDashboard from "./pages/MarketingDashboard"
import Facebook from "./pages/Facebook"
import DigitalPageHeader from "./components/DigitalPageHeader"
import MarketingAudiences from "./pages/MarketingAudiences"
import Website from "./pages/Website"
import Leads from "./pages/Leads"
import Contracts from "./pages/Contracts"
import JobBalances from "./pages/Balances"
import Balances from "./pages/XeroBalances"
import RTSList from "./pages/RTSList"
import SalesCommission from "./pages/SalesCommission"
import CustomerDetail from "./pages/CustomerDetail"
import Appointments from "./pages/Appointments"
import AppointmentDetail from "./pages/AppointmentDetail"
import AppointmentActions from "./components/AppointmentActions"
import PickupAppointment from "./pages/PickupAppointment"
import Login from "./pages/Login"
import SalesKPI from "./pages/SalesKPI"
import CanvasserKPI from "./pages/CanvasserKPI"
import Users from "./pages/Users"
import Permissions from "./pages/Permissions"
import Tasks from "./pages/Tasks"
import SEO from "./pages/SEO"
import MI from "./pages/MI"
import DailyReports from "./pages/DailyReports"
import Reviews from "./pages/Reviews"
import IntegrationLogs from "./pages/IntegrationLogs"
import Templates from "./pages/Templates"
import ECOFTemplate from "./pages/ECOFTemplate"
import AdminUserPreview from "./components/AdminUserPreview"
import ContractFile from "./pages/ContractFile"
import ECOFFile from "./pages/ECOFFile"
import OverstayFormFile from "./pages/OverstayFormFile"
import SurveyVideoFile from "./pages/SurveyVideoFile"
import SurveyPdfFile from "./pages/SurveyPdfFile"
import SolarBillFile from "./pages/SolarBillFile"
import EPVSApplications from "./pages/EPVSApplications"
import OutstandingSolarSurveys from "./pages/OutstandingSolarSurveys"
import SolarPipeline from "./pages/SolarPipeline"
import SolarPipelineKanban from "./pages/SolarPipelineKanban"
import SolarRework from "./pages/SolarRework"
import Hotkeys from "./pages/Hotkeys"
import LeadToCall from "./pages/LeadToCall"
import SMSInbox from "./pages/SMSInbox"
import DigitalTeam from "./pages/DigitalTeam"
import DNOApplications from "./pages/DNOApplications"
import UnitWork from "./pages/UnitWork"
import Plastics from "./pages/Plastics"
import NAPITSignOff from "./pages/NAPITSignOff"
import HomeshieldMCS from "./pages/HomeshieldMCS"
import SolarTimeline from "./pages/SolarTimeline"

import XeroManagementReports from "./pages/XeroManagementReports"
import UnallocatedLines from "./pages/UnallocatedLines"
import XeroSyncStatus from "./pages/XeroSyncStatus"
import XeroBills from "./pages/XeroBills"
import XeroInvoicesToMake from "./pages/XeroInvoicesToMake"

const DEALS_PAGE_SIZE = 50
const REPORTING_PAGE_SIZE = 1000

function App() {
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [profile, setProfile] = useState(null)
  const [profileLoaded, setProfileLoaded] = useState(false)
  const [previewUser, setPreviewUser] = useState(null)
  const [contracts, setContracts] = useState([])
  const [allDeals, setAllDeals] = useState([])
  const [commissionDeals, setCommissionDeals] = useState([])
  const [loading, setLoading] = useState(true)
  const [reportingLoading, setReportingLoading] = useState(true)
  const [commissionLoading, setCommissionLoading] = useState(true)
  const [error, setError] = useState("")
  const [page, setPage] = useState("dashboard")
  const [mobile, setMobile] = useState(false)
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("all")
  const [selected, setSelected] = useState(null)
  const [selectedSourcePage, setSelectedSourcePage] = useState("contracts")
  const [selectedAppointment, setSelectedAppointment] = useState(null)
  const [pickupAppointment, setPickupAppointment] = useState(null)
  const [contractsPage, setContractsPage] = useState(0)
  const [hasMoreContracts, setHasMoreContracts] = useState(false)

  useEffect(() => {
    if (!supabase) { setAuthLoading(false); return }
    let mounted = true
    async function loadSession() {
      const { data, error: sessionError } = await supabase.auth.getSession()
      if (!mounted) return
      if (sessionError) { console.error("Error loading auth session:", sessionError); setSession(null) }
      else setSession(data?.session || null)
      setAuthLoading(false)
    }
    loadSession()
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => { if (mounted) setSession(nextSession || null) })
    return () => { mounted = false; authListener?.subscription?.unsubscribe() }
  }, [])

  useEffect(() => {
    if (!session || !supabase) { setProfile(null); setPreviewUser(null); setProfileLoaded(false); return }
    let mounted = true
    setProfileLoaded(false)
    async function loadProfileAndPreview() {
      const { data: profileData, error: profileError } = await supabase.from("profiles").select("*").eq("auth_user_id", session.user.id).maybeSingle()
      if (!mounted) return
      if (profileError) console.error("Error loading user profile:", profileError)
      setProfile(profileData || null)
      setProfileLoaded(true)
      const { data: previewId, error: previewError } = await supabase.rpc("current_preview_profile_id")
      if (previewError) { console.error("Error loading admin preview:", previewError); return }
      if (!previewId) { setPreviewUser(null); return }
      const { data: previewProfile, error: previewProfileError } = await supabase.from("profiles").select("id, auth_user_id, full_name, display_name, email, role, permission_level, branch, department, active").eq("id", previewId).maybeSingle()
      if (!mounted) return
      if (previewProfileError) console.error("Error loading preview profile:", previewProfileError)
      setPreviewUser(previewProfile || null)
    }
    loadProfileAndPreview()
    return () => { mounted = false }
  }, [session])

  const isAdministrator = Number(profile?.permission_level) >= 4
  const effectivePermissionLevel = previewUser?.permission_level ?? profile?.permission_level ?? 0
  const effectiveRole = previewUser?.role ?? profile?.role ?? ""
  const effectiveUserEmail = previewUser?.email ?? session?.user?.email ?? ""
  const effectiveUserName = String((previewUser || profile)?.full_name || (previewUser || profile)?.display_name || "").trim().toLowerCase()
  const effectiveProfileId = (previewUser || profile)?.id || null
  const canAccessQuotesToWork = Number(effectivePermissionLevel) >= 4 || ["bf28bf29-564a-486c-ac79-6bc1bd395606", "7fbf98be-2d2d-404a-831d-dcecff74355a"].includes(effectiveProfileId)
  const effectiveDepartment = String((previewUser || profile)?.department || "").trim().toLowerCase()
  const canSeeInstallationsFolder = ![1, 2].includes(Number(effectivePermissionLevel)) || ["installation", "installations"].includes(effectiveDepartment)

  useEffect(() => {
    if (!session || !profileLoaded) return
    const restrictedPages = { xero: 4, "xero-management-reports": 4, "xero-sync-status": 4, "xero-invoices-to-make": 4, "purchase-orders": 4, "sales-performance": 2, "marketing-dashboard": 3, "canvasser-kpi": 3, balances: 4, "job-balances": 4, mi: 4, seo: 4, reviews: 4, users: 4, permissions: 4, tasks: 4, "daily-reports": 4, hotkeys: 4, templates: 4, "ecof-template": 4, "integration-logs": 4, pronto: 4, global: 4, "outstanding-solar-surveys": 0, "solar-pipeline": 4, "solar-pipeline-kanban": 4, "quotes-to-work": 4, "digital-team": 4, sms: 4, "dno-applications": 4, "napit-sign-off": 4, "easy-mcs": 4, "homeshield-mcs": 4, plastics: 4 }
    const requiredPermission = restrictedPages[page]
    const lacksPagePermission = page === "quotes-to-work"
      ? !canAccessQuotesToWork
      : Boolean(requiredPermission && effectivePermissionLevel < requiredPermission)
    if (lacksPagePermission || (page === "epvs-applications" && !canSeeInstallationsFolder)) {
      setPage("dashboard")
      if (window.location.pathname !== "/") window.history.replaceState({}, "", "/")
    }
  }, [page, session, profileLoaded, effectivePermissionLevel, canSeeInstallationsFolder, canAccessQuotesToWork])

  async function loadContracts(pageNumber = 0, searchValue = query, statusValue = status) {
    setLoading(true); setError("")
    if (!supabase) { setError("Supabase is not configured. Check your environment variables."); setLoading(false); return }
    const from = pageNumber * DEALS_PAGE_SIZE; const to = from + DEALS_PAGE_SIZE - 1; const search = String(searchValue || "").trim()
    let request = supabase.from("deals").select("*").order("sale_date", { ascending: false }).range(from, to)
    const effectiveDepartment = String((previewUser || profile)?.department || "").trim().toLowerCase()
    const canSeeEveryDeal = effectiveDepartment === "installations" || effectivePermissionLevel >= 3
    if (!canSeeEveryDeal) {
      const viewerId = previewUser?.id || profile?.id; let visibleSalespersonIds = []
      if (viewerId) {
        const { data: visibleProfiles, error: visibleProfilesError } = await supabase.from("profiles").select("pipedrive_person_id").or(`id.eq.${viewerId},sales_manager.eq.${viewerId},manager_id.eq.${viewerId}`)
        if (visibleProfilesError) throw visibleProfilesError
        visibleSalespersonIds = (visibleProfiles || []).map(row => String(row?.pipedrive_person_id || "").trim()).filter(Boolean)
      }
      if (visibleSalespersonIds.length) request = request.in("salesperson", visibleSalespersonIds)
      else request = request.eq("salesperson", "__NO_VISIBLE_SALESPERSON__")
    }
    if (search) { const escaped = search.replace(/[%_]/g, "\\$&").replace(/,/g, "\\,"); request = request.or(`customer_name.ilike.%${escaped}%,postcode.ilike.%${escaped}%,phone.ilike.%${escaped}%,contract_number.ilike.%${escaped}%`) }
    if (statusValue && statusValue !== "all") request = request.eq("status", statusValue)
    const { data, error: supabaseError } = await request
    if (supabaseError) { setError(supabaseError.message); setContracts([]); setHasMoreContracts(false) }
    else { setContracts(data || []); setContractsPage(pageNumber); setHasMoreContracts((data || []).length === DEALS_PAGE_SIZE) }
    setLoading(false)
  }

  async function loadAllDealsForReporting() {
    if (!supabase) return
    setReportingLoading(true)
    try { const results=[]; let from=0; while(true) { const {data,error:supabaseError}=await supabase.from("deals").select("*").order("sale_date",{ascending:false}).range(from,from+REPORTING_PAGE_SIZE-1); if(supabaseError) throw supabaseError; const batch=data||[]; results.push(...batch); if(batch.length<REPORTING_PAGE_SIZE) break; from+=REPORTING_PAGE_SIZE } setAllDeals(results) }
    catch(err){ console.error("Error loading all deals for reporting:",err); setError(err?.message||"Unable to load deals for reporting."); setAllDeals([]) }
    finally{ setReportingLoading(false) }
  }

  async function loadCommissionDeals() {
    if (!supabase) return
    setCommissionLoading(true)
    try { const results=[]; let from=0; const viewerId=previewUser?.id||profile?.id; const effectiveDepartment=String((previewUser||profile)?.department||"").trim().toLowerCase(); const canSeeEveryDeal=effectiveDepartment==="installations"||effectivePermissionLevel>=3; let visibleSalespersonIds=[]; if(!canSeeEveryDeal&&viewerId){const {data:visibleProfiles,error:visibleProfilesError}=await supabase.from("profiles").select("pipedrive_person_id").or(`id.eq.${viewerId},sales_manager.eq.${viewerId},manager_id.eq.${viewerId}`); if(visibleProfilesError) throw visibleProfilesError; visibleSalespersonIds=(visibleProfiles||[]).map(row=>String(row?.pipedrive_person_id||"").trim()).filter(Boolean)} while(true){let request=supabase.from("deals").select("*").not("pipedrive_stage","in","(Decline,Customer Cancelled,Returned To Sales,Awaiting Funds,On Hold,Pending Cancellation)").is("commission_paid_date",null).gte("sale_date","2026-01-01").order("installation_start_date",{ascending:true}).range(from,from+REPORTING_PAGE_SIZE-1); if(!canSeeEveryDeal) request=visibleSalespersonIds.length?request.in("salesperson",visibleSalespersonIds):request.eq("salesperson","__NO_VISIBLE_SALESPERSON__"); const {data,error:supabaseError}=await request; if(supabaseError) throw supabaseError; const batch=data||[]; results.push(...batch); if(batch.length<REPORTING_PAGE_SIZE) break; from+=REPORTING_PAGE_SIZE } setCommissionDeals(results) }
    catch(err){ console.error("Error loading commission deals:",err); setError(err?.message||"Unable to load commission data."); setCommissionDeals([]) }
    finally{ setCommissionLoading(false) }
  }

  useEffect(() => { if (!session) return; loadContracts(0, query, status); loadAllDealsForReporting(); loadCommissionDeals() }, [session, previewUser?.id])

  const filteredContracts = contracts
  const totalValue = allDeals.reduce((total, contract) => total + Number(contract.net_value || 0), 0)
  const averageValue = allDeals.length > 0 ? totalValue / allDeals.length : 0
  const today = new Date().toISOString().slice(0, 10)
  const upcomingInstallations = allDeals.filter(contract => contract.installation_date && contract.installation_date >= today).length

  function handleBackToDeals(){setSelected(null);setPage("contracts");window.history.pushState({},"","/contracts")}
  function handleDealSelect(deal, sourcePage = page) { if (!deal) return; setSelectedSourcePage(sourcePage); setSelected(deal); setSelectedAppointment(null); setPickupAppointment(null); window.history.pushState({ dealId: deal.id }, "", `/${sourcePage}/${deal.id}`) }
  function handleDealUpdated(updatedDeal){const excludedCommissionStages=new Set(["decline","customer cancelled","returned to sales","awaiting funds","on hold","pending cancellation"]);const stage=String(updatedDeal?.pipedrive_stage??"").trim().replace(/\s+/g," ").toLowerCase();const shouldRemoveFromCommissions=excludedCommissionStages.has(stage);setContracts(current=>current.map(contract=>contract.id===updatedDeal.id?updatedDeal:contract));setAllDeals(current=>current.map(contract=>contract.id===updatedDeal.id?updatedDeal:contract));setCommissionDeals(current=>shouldRemoveFromCommissions?current.filter(contract=>contract.id!==updatedDeal.id):current.map(contract=>contract.id===updatedDeal.id?updatedDeal:contract));setSelected(updatedDeal)}

  function handlePageChange(newPage) {
    const requiredPermission={"job-balances":4,"sales-performance":4,"marketing-dashboard":3,"canvasser-kpi":3,balances:4,mi:4,seo:4,reviews:4,users:4,permissions:4,tasks:4,hotkeys:4,templates:4,"integration-logs":4,pronto:4,global:4,"data-clean":4 ,"solar-backend":4,"unit-analysis":4,"installations-performance":4,"quotes-to-work":4,"iwa-certificates":4,"digital-team":4,"dno-applications":4,"unit-work":4,"napit-sign-off":4,"easy-mcs":4,"homeshield-mcs":4,"solar-timeline":4,"xero-invoices-to-make":4,"purchase-orders":4,sms:4}[newPage]
    if((requiredPermission&&effectivePermissionLevel<requiredPermission&&!(newPage==="quotes-to-work"&&canAccessQuotesToWork))||(newPage==="epvs-applications"&&!canSeeInstallationsFolder))return
    setSelected(null);setSelectedSourcePage("contracts");setSelectedAppointment(null);setPickupAppointment(null);setPage(newPage)
    if(newPage==="contracts"){setQuery("");setStatus("all");loadContracts(0,"","all")}
    window.history.pushState({},"",newPage==="dashboard"?"/":`/${newPage}`)
  }

  function handleSearchChange(value){setQuery(value);loadContracts(0,value,status)}
  function mapAppointment(appointment){if(!appointment)return null;return {...appointment,phone:appointment?.phone_number_1,email:appointment?.email_address}}
  function appointmentUrl(appointment){return `/appointments/${encodeURIComponent(appointment.appointment_row_id)}`}
  async function handleAppointmentSelect(appointment){if(!appointment?.appointment_row_id)return;let source=appointment;if(appointment._loadFullAppointment){const {data,error:detailError}=await supabase.rpc("get_deal_linked_appointment_details",{p_appointment_id:String(appointment.appointment_row_id)});if(detailError){setError(detailError.message||"Unable to load appointment information.");return}source=Array.isArray(data)?data[0]:data;if(!source){setError("This appointment is not available to your account.");return}}const mappedAppointment=mapAppointment(source);setSelected(null);setPickupAppointment(null);setSelectedAppointment(mappedAppointment);setPage("appointments");window.history.pushState({},"",appointmentUrl(mappedAppointment))}
  async function loadAppointmentFromUrl(appointmentId){if(!supabase||!appointmentId)return;setError("");const {data,error:appointmentError}=await supabase.from("appointments").select("*").eq("appointment_row_id",appointmentId).maybeSingle();if(appointmentError){console.error("Error loading appointment from URL:",appointmentError);setError(appointmentError.message);return}if(!data){setError("Appointment not available in this user preview.");window.history.replaceState({},"","/appointments");setPage("appointments");return}setSelected(null);setPickupAppointment(null);setSelectedAppointment(mapAppointment(data));setPage("appointments")}

  useEffect(() => {
    if (!session) return
    async function handlePopState(){
      const path=window.location.pathname.replace(/\/+$/,"/")||"/"
      if (path === "/contract-file/") { setSelected(null); setSelectedAppointment(null); setPickupAppointment(null); setPage("contract-file"); return }
      if (path === "/ecof-file/") { setSelected(null); setSelectedAppointment(null); setPickupAppointment(null); setPage("ecof-file"); return }
      if (path === "/overstay-form/") { setSelected(null); setSelectedAppointment(null); setPickupAppointment(null); setPage("overstay-form"); return }
      if (path === "/survey-video/") { setSelected(null); setSelectedAppointment(null); setPickupAppointment(null); setPage("survey-video"); return }
      if (path === "/survey-pdf/") { setSelected(null); setSelectedAppointment(null); setPickupAppointment(null); setPage("survey-pdf"); return }
      if (path === "/solar-bill/") { setSelected(null); setSelectedAppointment(null); setPickupAppointment(null); setPage("solar-bill"); return }
      const appointmentMatch=path.match(/^\/appointments\/([^/]+)$/)
      if(appointmentMatch){loadAppointmentFromUrl(decodeURIComponent(appointmentMatch[1]));return}
      // Restore a deal detail URL instead of dropping back to its parent page.
      // This matters on mobile browsers when returning from the native file picker.
      const dealMatch=path.match(/^\/([^/]+)\/([^/]+)$/)
      if(dealMatch){
        const routePage=decodeURIComponent(dealMatch[1])
        const dealId=decodeURIComponent(dealMatch[2])
        const {data:routeDeal,error:routeDealError}=await supabase.from("deals").select("*").eq("id",dealId).maybeSingle()
        if(routeDealError) console.error("Error restoring deal from URL:",routeDealError)
        if(routeDeal){
          setSelectedSourcePage(routePage)
          setSelected(routeDeal)
          setSelectedAppointment(null)
          setPickupAppointment(null)
          setPage(routePage)
          return
        }
      }
      setSelected(null);setSelectedAppointment(null);setPickupAppointment(null)
      setPage(path==="/"||path==="/dashboard"?"dashboard":path.slice(1))
    }
    handlePopState(); window.addEventListener("popstate",handlePopState); return()=>window.removeEventListener("popstate",handlePopState)
  },[session,previewUser?.id])

  function handleOpenPickup(){if(selectedAppointment?.result)setPickupAppointment(selectedAppointment)}
  function handleBackToAppointments(){setPickupAppointment(null);setSelectedAppointment(null);setPage("appointments");window.history.pushState({},"","/appointments")}
  function handleBackFromPickup(){setPickupAppointment(null)}
  function handlePickupCreated(updatedOriginal){setSelectedAppointment({...selectedAppointment,...updatedOriginal,phone:updatedOriginal?.phone_number_1,email:updatedOriginal?.email_address});setPickupAppointment(null)}
  function handleSignOut(){if(supabase)supabase.auth.signOut().catch(err=>console.error("Error signing out:",err))}
  function handleAppointmentUpdated(updatedAppointment){const mapped=mapAppointment(updatedAppointment);setSelectedAppointment(current=>current?{...current,...mapped}:mapped)}
  function clickLegacyButton(text){const host=document.querySelector(".appointment-detail-host");const button=host?Array.from(host.querySelectorAll("button")).find(candidate=>candidate.textContent.trim()===text):null;if(button){button.click();return true}return false}
  function handleLegacyConfirm(){clickLegacyButton("Confirm Appointment")}
  function handleLegacyResult(){clickLegacyButton("Result")}

  const headerPage=selected?"customer":selectedAppointment?"appointment":page==="canvasser-kpi"?"dashboard":page

  if(authLoading)return <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",background:"#f5f7fa",color:"#002d49",fontFamily:"Inter, Arial, sans-serif",fontSize:14}}>Loading CRM...</div>
  if(!session)return <Login />

  const displayName=previewUser?.display_name||previewUser?.full_name||profile?.display_name||profile?.full_name||session?.user?.user_metadata?.full_name||session?.user?.user_metadata?.name||"there"
  const currentHour=new Date().getHours()
  const greeting=currentHour<12?"Good Morning":currentHour<18?"Good Afternoon":"Good Evening"
  const homeContent=<section><div style={{marginBottom:18}}><h1 style={{margin:0,fontSize:22,color:"#222"}}>{greeting}, {displayName}</h1><p style={{margin:"5px 0 0",fontSize:11,color:"#888"}}>Welcome to the Homeshield Scotland CRM</p></div></section>

  let pageContent
  if (page === "xero") {

  } else if (page === "sms") {
    pageContent = <SMSInbox/>
  } else if (page === "contract-file") {
    pageContent = <ContractFile />
  } else if (page === "ecof-file") {
    pageContent = <ECOFFile />
  } else if (page === "overstay-form") {
    pageContent = <OverstayFormFile />
  } else if (page === "survey-video") {
    pageContent = <SurveyVideoFile />
  } else if (page === "survey-pdf") {
    pageContent = <SurveyPdfFile />
  } else if (page === "solar-bill") {
    pageContent = <SolarBillFile />
  } else if (pickupAppointment) {
    pageContent = <PickupAppointment appointment={pickupAppointment} onBack={handleBackFromPickup} onCreated={handlePickupCreated}/>
  } else if (selectedAppointment) {
    pageContent = <div style={{position:"relative"}}>
      <style>{`.appointment-detail-host > section > div:first-child > div:nth-child(2) > div:nth-child(2){display:none!important}@media (min-width:801px){.app > .sidebar{display:flex!important;transform:translateX(0)!important}.app > main{margin-left:250px!important;width:calc(100% - 250px)!important;padding:34px 42px!important}}@media (max-width:800px){.app > main{margin-left:0!important;width:100%!important;padding:22px 16px!important}}`}</style>
      <div style={{display:"flex",justifyContent:"flex-end",padding:"10px 24px 0",background:"#fff"}}>
        <AppointmentActions appointment={selectedAppointment} onUpdated={handleAppointmentUpdated} onConfirm={handleLegacyConfirm} onResult={handleLegacyResult} onOpenPickup={handleOpenPickup}/>
      </div>
      <div className="appointment-detail-host">
        <AppointmentDetail appointment={selectedAppointment} permissionLevel={effectivePermissionLevel} role={effectiveRole} onBack={handleBackToAppointments} onUpdated={handleAppointmentUpdated} onOpenDeal={deal => handleDealSelect(deal, "contracts")}/>
      </div>
    </div>
  } else if (selected) {
    pageContent = <CustomerDetail deal={selected} onBack={handleBackToDeals} onUpdated={handleDealUpdated} onOpenAppointment={handleAppointmentSelect} permissionLevel={effectivePermissionLevel}/>
  } else if (page === "dashboard") {
    pageContent = homeContent
  } else if (page === "hotkeys") {
    pageContent = <Hotkeys/>
  } else if (page === "lead-to-call") {
    pageContent = <LeadToCall/>
  } else if (page === "global") {
    pageContent = <GlobalResults />
  } else if (page === "outstanding-solar-surveys") {
    pageContent = <OutstandingSolarSurveys onSelectDeal={deal => handleDealSelect(deal, page)}/>
  } else if (page === "solar-timeline") {
    pageContent = <SolarTimeline/>
  } else if (page === "solar-pipeline") {
    pageContent = <SolarPipeline onSelectDeal={deal => handleDealSelect(deal, page)}/>
  } else if (page === "solar-pipeline-kanban") {
    pageContent = <SolarPipelineKanban onSelectDeal={deal => handleDealSelect(deal, page)}/>
  } else if (page === "unit-work") {
    pageContent = <UnitWork/>
  } else if (page === "plastics") {
    pageContent = <Plastics/>
  } else if (page === "digital-team") {
    pageContent = <DigitalTeam permissionLevel={effectivePermissionLevel} onOpenAppointment={handleAppointmentSelect}/>
  } else if (page === "dno-applications") {
    pageContent = <DNOApplications onSelectDeal={deal => handleDealSelect(deal, page)}/>
  } else if (page === "napit-sign-off") {
    pageContent = <NAPITSignOff onSelectDeal={deal => handleDealSelect(deal, page)}/>
  } else if ((page === "homeshield-mcs" || page === "easy-mcs")) {
    pageContent = <HomeshieldMCS onSelectDeal={deal => handleDealSelect(deal, page)}/>
  } else if (page === "quotes-to-work") {
    pageContent = <SolarRework quotesOnly previewUser={previewUser} onSelectAppointment={handleAppointmentSelect}/>
  } else if (page === "epvs-applications") {
    pageContent = <EPVSApplications/>
  } else if (page === "sales-performance") {
    pageContent = <SalesPerformance contracts={allDeals} total={totalValue} avg={averageValue} upcoming={upcomingInstallations} setSelected={deal => handleDealSelect(deal, page)}/>
  } else if (page === "installations-performance") {
    pageContent = <InstallationsPerformance deals={allDeals} loading={reportingLoading} onRefresh={loadAllDealsForReporting}/>
  } else if (page === "xero-management-reports") {
    pageContent = <XeroManagementReports onSelectDeal={deal => handleDealSelect(deal, page)}/>
  } else if (page === "unallocated-lines") {
    pageContent = <UnallocatedLines/>
  } else if (page === "xero-sync-status") {
    pageContent = <XeroSyncStatus/>
  } else if (page === "purchase-orders") {
    pageContent = <XeroBills embeddedPurchaseOrdersOnly />
  } else if (page === "xero-invoices-to-make") {
    pageContent = <XeroInvoicesToMake onSelectDeal={deal => handleDealSelect(deal, page)}/>
  } else if (page === "balances") {
    pageContent = <Balances onSelectDeal={deal => handleDealSelect(deal, page)}/>
  } else if (page === "job-balances") {
    pageContent = <JobBalances onSelect={deal => { setSelected(deal); setSelectedSourcePage("job-balances"); setPage("job-balances"); window.history.pushState({}, "", `/job-balances/${deal.id}`) }}/>
  } else if (page === "epvs") {
    pageContent = <EPVSCalculator/>
  } else if (page === "fit-sheet") {
    pageContent = <FitSheet setSelected={deal=>handleDealSelect(deal, page)}/>
  } else if (page === "contracts") {
    pageContent = <Contracts contracts={filteredContracts} loading={loading} query={query} setQuery={handleSearchChange} page={contractsPage} pageSize={DEALS_PAGE_SIZE} hasMore={hasMoreContracts} onNextPage={()=>loadContracts(contractsPage+1)} onPreviousPage={()=>loadContracts(Math.max(contractsPage-1,0))} setSelected={deal=>{setSelected(deal);setPage("contracts");window.history.pushState({},"","/contracts/"+deal.id)}}/>
  } else if (page === "installations") {
    pageContent = <Installations/>
  } else if (page === "marketing-tv") {
    pageContent = <MarketingTV onSelectAppointment={handleAppointmentSelect}/>
  } else if (page === "marketing-dashboard") {
    pageContent = <MarketingDashboard permissionLevel={effectivePermissionLevel}/>
  } else if (page === "paid-ads") {
    pageContent = <section><DigitalPageHeader title="Paid Ads" subtitle="Manage paid advertising activity, campaigns and performance."/><Facebook/></section>
  } else if (page === "website") {
    pageContent = <Website/>
  } else if (page === "email-sms-campaigns") {
    pageContent = <MarketingAudiences/>
  } else if (page === "leads") {
    pageContent = <Leads/>
  } else if (page === "rts-list") {
    pageContent = <RTSList/>
  } else if (page === "commissions") {
    pageContent = <SalesCommission/>
  } else if (page === "appointments") {
    pageContent = <Appointments onSelect={handleAppointmentSelect}/>
  } else if (page === "sales-kpi") {
    pageContent = <SalesKPI deals={allDeals} loading={reportingLoading}/>
  } else if (page === "canvasser-kpi") {
    pageContent = <CanvasserKPI deals={allDeals} loading={reportingLoading}/>
  } else if (page === "users") {
    pageContent = <Users/>
  } else if (page === "permissions") {
    pageContent = <Permissions/>
  } else if (page === "tasks") {
    pageContent = <Tasks/>
  } else if (page === "seo") {
    pageContent = <SEO/>
  } else if (page === "mi") {
    pageContent = <MI/>
  } else if (page === "daily-reports") {
    pageContent = <DailyReports/>
  } else if (page === "reviews") {
    pageContent = <Reviews setMobile={setMobile}/>
  } else if (page === "integration-logs") {
    pageContent = <IntegrationLogs setMobile={setMobile}/>
  } else if (page === "templates") {
    pageContent = <Templates/>
  } else if (page === "ecof-template") {
    pageContent = <ECOFTemplate onBack={() => handlePageChange("templates")}/>
  } else {
    pageContent = <Dashboard deals={allDeals} setSelected={deal=>handleDealSelect(deal, page)}/>
  }

  return <div className="app">
    <Sidebar page={page} setPage={handlePageChange} mobile={mobile} userId={effectiveProfileId} userName={(previewUser || profile)?.full_name || (previewUser || profile)?.display_name || ""} setMobile={setMobile} onSignOut={handleSignOut} permissionLevel={effectivePermissionLevel} department={previewUser?.department ?? profile?.department ?? ""}/>
    <main>
      <Header page={headerPage} setMobile={setMobile}/>
      {error&&page!=="epvs"&&page!=="epvs-applications"&&<div className="error"><b>Database error</b><span>{error}</span></div>}
      {isAdministrator&&page==="users"&&<AdminUserPreview activeUser={previewUser} onStart={user=>{setPreviewUser(user);setSelected(null);setSelectedAppointment(null);setPickupAppointment(null);setPage("appointments");window.history.pushState({},"","/appointments")}} onStop={async()=>{setPreviewUser(null);setSelectedAppointment(null);setPickupAppointment(null);setPage("users");window.history.pushState({},"","/users")}}/>}
      {isAdministrator&&previewUser&&page!=="users"&&<AdminUserPreview activeUser={previewUser} onStart={()=>{}} onStop={async()=>{setPreviewUser(null);setSelectedAppointment(null);setPickupAppointment(null);setPage("users");window.history.pushState({},"","/users")}}/>}
      {pageContent}
    </main>
  </div>
}

export default App