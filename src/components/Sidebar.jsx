import React from "react"
import {
  LayoutDashboard, Users, Download, Tag, FileText, ChevronDown, ChevronRight, BarChart3, CalendarDays, Facebook as FacebookIcon,
  Wrench, PoundSterling, CreditCard, Headphones, Settings, Target, ClipboardCheck,
  Megaphone, Phone, Handshake, Trophy, AlertTriangle, Receipt, UserRound,
  MessageCircle, UserCog, FileCheck, LogOut, ClipboardList, Lock, KanbanSquare,
  Presentation, Clipboard, Calculator, ShoppingCart, Building2, Search, Database, Star, Sun, Zap, Map, Boxes, Link2, RefreshCw, BriefcaseBusiness, Globe,
} from "lucide-react"
import CallLog from "../pages/CallLog"
import PhoneDialer from "./PhoneDialer"

function normaliseDepartment(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
}

function getDepartmentFolder(department) {
  const value = normaliseDepartment(department)
  const departmentMap = {
    marketing: "marketing",
    sales: "sales",
    "central confirmation": "sales",
    "central confirmation manager": "sales",
    procurement: "procurement",
    installations: "installation",
    installation: "installation",
    remedials: "customerService",
    "customer service": "customerService",
    accounts: "finance",
    finance: "finance",
    "head office": "headOffice",
    "digital team": "digitalTeam",
  }
  return departmentMap[value] || null
}

function Sidebar({ page, setPage, mobile, setMobile, onSignOut, permissionLevel = 1, department = "", userName = "", userId = null }) {
  const numericPermissionLevel = Number(permissionLevel) || 0
  const canAccessWorkInProgress = numericPermissionLevel >= 4
  const isAdministrator = numericPermissionLevel >= 4
  const isDepartmentRestricted = numericPermissionLevel === 1 || numericPermissionLevel === 2
  const departmentFolder = getDepartmentFolder(department)
  const canSeeFolder = (folder) => !isDepartmentRestricted || departmentFolder === folder
  const canAccessMarketingDashboard = numericPermissionLevel >= 3
  const canAccessCanvasserKPI = numericPermissionLevel >= 3
  const canAccessBalances = numericPermissionLevel >= 4
  const canAccessQuotesToWork = isAdministrator || ["bf28bf29-564a-486c-ac79-6bc1bd395606", "7fbf98be-2d2d-404a-831d-dcecff74355a"].includes(userId)

  const [openFolders, setOpenFolders] = React.useState({
    sales: false, marketing: false, installation: false, finance: false,
    customerService: false, admin: false, procurement: false,
    headOffice: false, digitalTeam: false, workInProgress: false,
  })
  React.useEffect(() => {
    if (!isDepartmentRestricted || !departmentFolder) return
    setOpenFolders(current => ({ ...current, [departmentFolder]: true }))
  }, [isDepartmentRestricted, departmentFolder])

  const [showPhoneDialer, setShowPhoneDialer] = React.useState(false)
  const [showCallLog, setShowCallLog] = React.useState(false)

  const toggleFolder = (folder) => setOpenFolders(current => ({ ...current, [folder]: !current[folder] }))
  const navigate = (pageName) => { setPage(pageName); setMobile(false) }
  const isActive = (pageName) => page === pageName

  const canAccessRoute = (route) => {
    const requiredPermission = {
      sms: 4,
      xero: 4,
      "xero-management-reports": 4, "xero-sync-status": 4,
      "permissions": 4, "solar-timeline": 4, "solar-pipeline": 4, "solar-pipeline-kanban": 4,
      "dno-applications": 4, "napit-sign-off": 4, "homeshield-mcs": 4, "unit-work": 4,
      "ecof-template": 4, "templates": 4, "tasks": 4, "digital-team": 4,
      "marketing-dashboard": 4, "sales-performance": 4, "installations-performance": 4,
      "unallocated-lines": 4,
      "sales-performance": 4,
      "quotes-to-work": 4,
      "marketing-dashboard": 3,
      "canvasser-kpi": 3,
      balances: 4, "job-balances": 4,
      mi: 4, seo: 4, reviews: 4, users: 4, tasks: 4, "daily-reports": 4,
      templates: 4, "integration-logs": 4, global: 4, "data-spend": 4, "map-of-installs": 4, "installations-performance": 4, "digital-team": 4,
    }[route]
    return route === "quotes-to-work" ? canAccessQuotesToWork : (!requiredPermission || numericPermissionLevel >= requiredPermission)
  }

  React.useEffect(() => {
    if (!numericPermissionLevel) return
    const path = window.location.pathname.replace(/^\/+|\/+$/g, "")
    const route = path === "" ? "dashboard" : path.split("/")[0]
    if (!canAccessRoute(route)) {
      setPage("dashboard")
      if (window.location.pathname !== "/") window.history.replaceState({}, "", "/")
      window.dispatchEvent(new PopStateEvent("popstate"))
    }
  }, [numericPermissionLevel])

  const callLogOverlay = showCallLog && typeof document !== "undefined"
    ? <CallLog onClose={() => setShowCallLog(false)} />
    : null

  return (
    <>
      <style>{`@media (max-width:900px){.sidebar{transform:translateX(-100%);transition:transform .2s ease;z-index:1000}.sidebar.sidebar-open{transform:translateX(0)}.sidebar-overlay{display:block;position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:999}main{margin-left:0;width:100%;padding:22px 18px}.mobile-menu{display:inline-flex}}`}</style>
      {mobile && <div className="sidebar-overlay" onClick={() => setMobile(false)} />}
      <aside className={`sidebar ${mobile ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">C</div>
          <div><strong>Homeshield Scotland</strong><span>CRM</span></div>
        </div>

        <nav className="sidebar-nav">
          <button type="button" className={`sidebar-item ${isActive("dashboard") ? "active" : ""}`} onClick={() => navigate("dashboard")}>
            <LayoutDashboard size={18}/><span>Home</span>
          </button>
          <div className="sidebar-divider" />

          <Folder visible={canSeeFolder("sales")} title="Sales" icon={Target} open={openFolders.sales} onClick={() => toggleFolder("sales")}>
            <NavItem icon={LayoutDashboard} label="Mastersheet" active={isActive("marketing-tv")} onClick={() => navigate("marketing-tv")}/>
            <NavItem icon={CalendarDays} label="Appointments" active={isActive("appointments")} onClick={() => navigate("appointments")}/>
            <NavItem icon={FileText} label="Deals" active={isActive("contracts")} onClick={() => navigate("contracts")}/>
            <NavItem icon={FileCheck} label="RTS List" active={isActive("rts-list")} onClick={() => navigate("rts-list")}/>
            <NavItem icon={PoundSterling} label="Commissions" active={isActive("commissions")} onClick={() => navigate("commissions")}/>
            <NavItem icon={Trophy} label="Sales KPI" active={isActive("sales-kpi")} onClick={() => navigate("sales-kpi")}/>
            <NavItem icon={ClipboardCheck} label="Outstanding Solar Surveys" active={isActive("outstanding-solar-surveys")} onClick={() => navigate("outstanding-solar-surveys")}/>
            <NavItem icon={FileText} label="Quotes To Work" active={isActive("quotes-to-work")} onClick={() => navigate("quotes-to-work")} disabled={!canAccessQuotesToWork} locked={!canAccessQuotesToWork}/>
          </Folder>




          <Folder visible={canSeeFolder("installation")} title="Installations" icon={Wrench} open={openFolders.installation} onClick={() => toggleFolder("installation")}>
            <NavItem icon={ClipboardCheck} label="Fit Sheet" active={isActive("fitsheet")} onClick={() => navigate("fitsheet")}/>
            {canSeeFolder("installation") && <NavItem icon={Link2} label="EPVS Applications" active={isActive("epvs-applications")} onClick={() => navigate("epvs-applications")}/>}
          </Folder>











          <div className="sidebar-divider" />

          {canAccessWorkInProgress && <Folder title="Work in progress" icon={Wrench} open={openFolders.workInProgress} onClick={() => toggleFolder("workInProgress")}>
          <Folder visible={canSeeFolder("marketing")} title="Marketing" icon={Megaphone} open={openFolders.marketing} onClick={() => toggleFolder("marketing")}>
            <NavItem icon={Target} label="Leads" active={isActive("leads")} onClick={() => navigate("leads")}/>
            <NavItem icon={Phone} label="Call Log" onClick={() => setShowCallLog(true)}/>
            <NavItem icon={CalendarDays} label="Booked Leads" disabled/>
            <NavItem icon={Handshake} label="Commissions" disabled/>
            </Folder>
          <Folder title="Sales" icon={Target} open={openFolders.sales} onClick={() => toggleFolder("sales")} />
              <Folder visible={canSeeFolder("procurement")} title="Procurement" icon={Clipboard} open={openFolders.procurement} onClick={() => toggleFolder("procurement")}>
              <NavItem icon={ClipboardCheck} label="Surveys" disabled/>
              <NavItem icon={CalendarDays} label="Cover Calls" disabled/>
              <NavItem icon={Calculator} label="Costing" disabled/>
              <NavItem icon={ShoppingCart} label="Ordering" disabled/>
            </Folder>
          <Folder title="Installations" icon={Wrench} open={openFolders.installation} onClick={() => toggleFolder("installation")}>
            <NavItem icon={KanbanSquare} label="Kanban" active={isActive("installations")} onClick={() => navigate("installations")}/>
            <NavItem icon={AlertTriangle} label="Installation Issues" disabled/>
            <NavItem icon={Sun} label="Homeshield MCS" active={isActive("homeshield-mcs")} onClick={() => navigate("homeshield-mcs")}/>
            <NavItem icon={Zap} label="DNO Applications" active={isActive("dno-applications")} onClick={() => navigate("dno-applications")}/>
            <NavItem icon={ClipboardCheck} label="NAPIT Sign Off" active={isActive("napit-sign-off")} onClick={() => navigate("napit-sign-off")}/>
          </Folder>





            <Folder visible={canSeeFolder("customerService")} title="Remedials" icon={Headphones} open={openFolders.customerService} onClick={() => toggleFolder("customerService")}>
              <NavItem icon={UserRound} label="Customers" disabled/>
              <NavItem icon={MessageCircle} label="Follow-ups" disabled/>
              <NavItem icon={AlertTriangle} label="Complaints" disabled/>
            </Folder>

            <Folder visible={canSeeFolder("finance")} title="Accounts" icon={PoundSterling} open={openFolders.finance} onClick={() => toggleFolder("finance")}>
              <NavItem icon={PoundSterling} label="Revenue" disabled/>
              <NavItem icon={CreditCard} label="Job Balances" active={isActive("job-balances")} onClick={() => navigate("job-balances")} disabled={!canAccessBalances} locked={!canAccessBalances}/>
              <NavItem icon={CreditCard} label="Payments" disabled/>
              <NavItem icon={Receipt} label="Invoices" disabled/>\n
            </Folder>

            <Folder visible={canSeeFolder("headOffice")} title="Head Office" icon={Building2} open={openFolders.headOffice} onClick={() => toggleFolder("headOffice")}>
              <NavItem icon={BarChart3} label="MI" active={isActive("mi")} onClick={() => navigate("mi")}/>
              <NavItem icon={Star} label="Reviews" active={isActive("reviews")} onClick={() => navigate("reviews")}/>
              <NavItem icon={FileText} label="Daily Reports" active={isActive("daily-reports")} onClick={() => navigate("daily-reports")} disabled={!isAdministrator} locked={!isAdministrator}/>
              <NavItem icon={Building2} label="Fleet" disabled/>
              <NavItem icon={Handshake} label="Agency Agreements" disabled/>
              <NavItem icon={ClipboardList} label="Training Log" disabled/>
              <NavItem icon={CalendarDays} label="Holidays / RTO" disabled/>
              <NavItem icon={FileText} label="Documents / Brochures" disabled/>
            </Folder>

            <Folder visible={canSeeFolder("digitalTeam")} title="Digital Team" icon={Search} open={openFolders.digitalTeam} onClick={() => toggleFolder("digitalTeam")}>
              <NavItem icon={MessageCircle} label="Email/SMS Campaigns" active={isActive("email-sms-campaigns")} onClick={() => navigate("email-sms-campaigns")}/>
              <NavItem icon={Globe} label="Website" active={isActive("website")} onClick={() => navigate("website")}/>
              <NavItem icon={FacebookIcon} label="Paid Ads" active={isActive("paid-ads")} onClick={() => navigate("paid-ads")}/>
            </Folder>

            {isAdministrator && <Folder title="Administration" icon={Settings} open={openFolders.admin} onClick={() => toggleFolder("admin")}>
              <NavItem icon={UserCog} label="Users" active={isActive("users")} onClick={() => navigate("users")}/>
              <NavItem icon={Database} label="API & Webhooks" active={isActive("integration-logs")} onClick={() => navigate("integration-logs")}/>
              <NavItem icon={Settings} label="Settings" disabled/>
            <NavItem icon={Presentation} label="Templates" active={isActive("templates")} onClick={() => navigate("templates")}/>
            <NavItem icon={FileText} label="ECOF Template" active={isActive("ecof-template")} onClick={() => navigate("ecof-template")}/>
            </Folder>}



            {isAdministrator && <>
            <NavItem icon={Phone} label="Softphone" active={false} onClick={() => { setShowPhoneDialer(true); setMobile(false) }}/>
            <NavItem icon={BarChart3} label="Xero Management Reports" active={isActive("xero-management-reports")} onClick={() => navigate("xero-management-reports")}/>
            <NavItem icon={RefreshCw} label="Xero Sync Status" active={isActive("xero-sync-status")} onClick={() => navigate("xero-sync-status")}/>
            <NavItem icon={Receipt} label="Unallocated Lines" active={isActive("unallocated-lines")} onClick={() => navigate("unallocated-lines")}/>
            <NavItem icon={CreditCard} label="Balances" active={isActive("balances")} onClick={() => navigate("balances")} disabled={!canAccessBalances} locked={!canAccessBalances}/>
            <NavItem icon={Lock} label="Permissions" active={isActive("permissions")} onClick={() => navigate("permissions")}/>

            <NavItem icon={BarChart3} label="Marketing Dashboard" active={isActive("marketing-dashboard")} onClick={() => navigate("marketing-dashboard")} disabled={!canAccessMarketingDashboard} locked={!canAccessMarketingDashboard}/>
            <NavItem icon={BarChart3} label="Sales Performance" active={isActive("sales-performance")} onClick={() => navigate("sales-performance")}/>
            <NavItem icon={CalendarDays} label="Installations Performance" active={isActive("installations-performance")} onClick={() => navigate("installations-performance")}/>
            <NavItem icon={ClipboardList} label="Tasks" active={isActive("tasks")} onClick={() => navigate("tasks")}/>
            <NavItem icon={CalendarDays} label="Solar Timeline" active={isActive("solar-timeline")} onClick={() => navigate("solar-timeline")}/>
            <NavItem icon={Sun} label="Solar Pipeline" active={isActive("solar-pipeline")} onClick={() => navigate("solar-pipeline")}/>
            <NavItem icon={ClipboardCheck} label="Solar Pipeline Kanban" active={isActive("solar-pipeline-kanban")} onClick={() => navigate("solar-pipeline-kanban")}/>
            <NavItem icon={Boxes} label="Unit Work" active={isActive("unit-work")} onClick={() => navigate("unit-work")}/>
            <NavItem icon={Zap} label="DNO Applications" active={isActive("dno-applications")} onClick={() => navigate("dno-applications")}/>\n            <NavItem icon={Search} label="Digital Team" active={isActive("digital-team")} onClick={() => navigate("digital-team")}/>
            </>}
          </Folder>}
        </nav>

        <div className="sidebar-footer" style={{marginTop:"auto",flexDirection:"column",alignItems:"stretch",gap:10}}>
          <button type="button" onClick={onSignOut} style={{width:"100%",border:0,background:"transparent",color:"inherit",display:"flex",alignItems:"center",gap:10,padding:"8px 0",cursor:"pointer",font:"inherit",textAlign:"left"}}>
            <LogOut size={16}/><span style={{fontWeight:600}}>Sign out</span>
          </button>
          <div style={{display:"flex",alignItems:"center",gap:10}}>
            <div className="sidebar-footer-icon"><Settings size={16}/></div>
            <div><strong>CRM System</strong><span>v1.0</span></div>
          </div>
        </div>
      </aside>

      {callLogOverlay}
      {showPhoneDialer && <PhoneDialer onClose={() => setShowPhoneDialer(false)}/>} 
    </>
  )
}

function Folder({ title, icon: Icon, open, onClick, children, visible = true }) {
  if (!visible) return null
  return <div className="sidebar-folder">
    <button type="button" className="sidebar-folder-header" onClick={onClick}>
      <span className="sidebar-folder-left"><Icon size={17}/><span>{title}</span></span>
      {open ? <ChevronDown size={15}/> : <ChevronRight size={15}/>} 
    </button>
    {open && <div className="sidebar-folder-items">{children}</div>}
  </div>
}

function NavItem({ icon: Icon, label, active = false, onClick, disabled = false, locked = false }) {
  return <button type="button" className={`sidebar-subitem ${active ? "active" : ""} ${disabled ? "disabled" : ""}`} onClick={disabled ? undefined : onClick} disabled={disabled}>
    <span className="sidebar-subitem-icon"><Icon size={15}/></span>
    <span>{label}</span>
    {locked ? <Lock size={13} color="#b8c0c8" style={{marginLeft:"auto"}}/> : disabled ? <span className="coming-soon">Soon</span> : null}
  </button>
}

export default Sidebar
