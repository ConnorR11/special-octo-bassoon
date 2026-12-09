import React, { useEffect, useMemo, useState } from "react"
import { ShieldCheck, RefreshCw, Save, Users, Building2, Lock, Eye, Pencil, Search } from "lucide-react"
import { supabase } from "../lib/supabase"

const accessOptions = [
  { value: "none", label: "No access" },
  { value: "view", label: "View only" },
  { value: "edit", label: "View & edit" },
]
const accessRank = { none: 0, view: 1, edit: 2 }
const departments = [
  "Sales", "Marketing", "Digital Team", "Solar", "Installations",
  "Procurement", "Customer Service", "Finance", "Head Office",
]
const keyFor = value => String(value || "").trim().toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")

export default function Permissions() {
  const [tab, setTab] = useState("departments")
  const [departmentRows, setDepartmentRows] = useState([])
  const [modules, setModules] = useState([])
  const [roles, setRoles] = useState([])
  const [roleRows, setRoleRows] = useState([])
  const [users, setUsers] = useState([])
  const [memberships, setMemberships] = useState([])
  const [overrides, setOverrides] = useState([])
  const [selectedDepartment, setSelectedDepartment] = useState("")
  const [selectedRole, setSelectedRole] = useState("")
  const [selectedUser, setSelectedUser] = useState("")
  const [draft, setDraft] = useState({})
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")

  async function load() {
    if (!supabase) { setError("Supabase is not configured."); setLoading(false); return }
    setLoading(true); setError(""); setNotice("")
    try {
      const [d, m, r, rp, u, ud, ov] = await Promise.all([
        supabase.from("crm_departments").select("*").eq("active", true).order("sort_order"),
        supabase.from("crm_modules").select("*").eq("active", true).order("sort_order"),
        supabase.from("crm_roles").select("*").order("sort_order"),
        supabase.from("crm_role_permissions").select("*"),
        supabase.from("profiles").select("id,full_name,display_name,email,department,role,active").eq("active", true).order("full_name"),
        supabase.from("crm_user_departments").select("*, department:crm_departments(id,key,name), role:crm_roles(id,key,name)"),
        supabase.from("crm_user_permission_overrides").select("*"),
      ])
      for (const result of [d,m,r,rp,u,ud,ov]) if (result.error) throw result.error
      setDepartmentRows(d.data || []); setModules(m.data || []); setRoles(r.data || [])
      setRoleRows(rp.data || []); setUsers(u.data || []); setMemberships(ud.data || []); setOverrides(ov.data || [])
      if (!selectedDepartment && d.data?.length) setSelectedDepartment(d.data[0].id)
      if (!selectedRole && r.data?.length) setSelectedRole(r.data[0].id)
      if (!selectedUser && u.data?.length) setSelectedUser(u.data[0].id)
      const initial = {}
      for (const row of d.data || []) initial[`dept:${row.id}`] = {}
      for (const row of m.data || []) for (const dept of d.data || []) initial[`dept:${dept.id}`][row.id] = "none"
      for (const row of (await supabase.from("crm_department_permissions").select("*")).data || []) initial[`dept:${row.department_id}`][row.module_id] = row.access_level
      for (const row of rp.data || []) {
        initial[`role:${row.role_id}`] ||= {}
        initial[`role:${row.role_id}`][row.module_id] = row.access_level
      }
      for (const row of ov.data || []) {
        initial[`user:${row.profile_id}`] ||= {}
        initial[`user:${row.profile_id}`][row.module_id] = row.access_level
      }
      setDraft(initial)
    } catch (e) { setError(e.message || "Unable to load permissions.") }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  const currentDepartment = departmentRows.find(x => x.id === selectedDepartment)
  const currentRole = roles.find(x => x.id === selectedRole)
  const currentUser = users.find(x => x.id === selectedUser)
  const filteredModules = useMemo(() => modules.filter(m => {
    const q = search.trim().toLowerCase()
    return !q || m.name.toLowerCase().includes(q) || (m.department_key || "").toLowerCase().includes(q)
  }), [modules, search])

  function setAccess(scope, moduleId, value) {
    setDraft(prev => ({ ...prev, [scope]: { ...(prev[scope] || {}), [moduleId]: value } }))
  }

  async function saveDepartment() {
    if (!selectedDepartment) return
    setSaving(true); setError(""); setNotice("")
    try {
      const rows = modules.map(m => ({ department_id: selectedDepartment, module_id: m.id, access_level: draft[`dept:${selectedDepartment}`]?.[m.id] || "none" }))
      const { error: e } = await supabase.from("crm_department_permissions").upsert(rows, { onConflict: "department_id,module_id" })
      if (e) throw e
      setNotice(`Saved default permissions for ${currentDepartment?.name || "department"}.`)
      await load()
    } catch (e) { setError(e.message || "Unable to save department permissions.") }
    finally { setSaving(false) }
  }

  async function saveRole() {
    if (!selectedRole) return
    setSaving(true); setError(""); setNotice("")
    try {
      const rows = modules.map(m => ({ role_id: selectedRole, module_id: m.id, access_level: draft[`role:${selectedRole}`]?.[m.id] || "none" }))
      const { error: e } = await supabase.from("crm_role_permissions").upsert(rows, { onConflict: "role_id,module_id" })
      if (e) throw e
      setNotice(`Saved permissions for ${currentRole?.name || "role"}.`)
      await load()
    } catch (e) { setError(e.message || "Unable to save role permissions.") }
    finally { setSaving(false) }
  }

  async function saveUser() {
    if (!selectedUser) return
    setSaving(true); setError(""); setNotice("")
    try {
      const rows = modules.filter(m => draft[`user:${selectedUser}`]?.[m.id]).map(m => ({
        profile_id: selectedUser, module_id: m.id,
        access_level: draft[`user:${selectedUser}`][m.id],
        reason: "Set in CRM Permissions"
      }))
      const { error: delError } = await supabase.from("crm_user_permission_overrides").delete().eq("profile_id", selectedUser)
      if (delError) throw delError
      if (rows.length) {
        const { error: e } = await supabase.from("crm_user_permission_overrides").insert(rows)
        if (e) throw e
      }
      setNotice(`Saved individual overrides for ${currentUser?.full_name || currentUser?.email || "user"}.`)
      await load()
    } catch (e) { setError(e.message || "Unable to save user overrides.") }
    finally { setSaving(false) }
  }

  function sidebarStatus(level) { return level && level !== "none" ? "Shown in sidebar" : "Hidden from sidebar" }

  function accessSelect(scope, moduleId) {
    return <select value={draft[scope]?.[moduleId] || "none"} onChange={e => setAccess(scope, moduleId, e.target.value)}
      style={{ minWidth: 142, border: "1px solid #d8e0e7", borderRadius: 8, padding: "8px 10px", background: "#fff", color: "#18364b", fontSize: 13 }}>
      {accessOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  }

  const panel = { background: "#fff", border: "1px solid #e4eaf0", borderRadius: 12, padding: 18 }
  const button = { border: "1px solid #d5dee6", borderRadius: 8, padding: "9px 13px", background: "#fff", color: "#18364b", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 7 }
  const primary = { ...button, background: "#073b56", borderColor: "#073b56", color: "#fff" }

  return <div style={{ maxWidth: 1400, margin: "0 auto", color: "#17364b" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", marginBottom: 20 }}>
      <div><div style={{ display: "flex", alignItems: "center", gap: 10 }}><ShieldCheck size={23}/><h1 style={{ margin: 0, fontSize: 25 }}>CRM Permissions</h1></div>
        <p style={{ margin: "7px 0 0", color: "#6b7d8b", fontSize: 14 }}>Manage module access and sidebar visibility through department defaults, role defaults and individual exceptions.</p></div>
      <button type="button" style={button} onClick={load} disabled={loading}><RefreshCw size={15}/>Refresh</button>
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 12, marginBottom: 18 }}>
      {[{label:"Departments",value:departmentRows.length,icon:<Building2 size={18}/>},{label:"CRM modules",value:modules.length,icon:<Lock size={18}/>},{label:"Active users",value:users.length,icon:<Users size={18}/>}].map(x=><div key={x.label} style={panel}><div style={{ display:"flex",gap:9,alignItems:"center",color:"#718391",fontSize:13 }}>{x.icon}{x.label}</div><div style={{fontSize:26,fontWeight:750,marginTop:8}}>{x.value}</div></div>)}
    </div>
    <div style={{ ...panel, padding: 8, display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 16 }}>
      {[["departments","Department defaults"],["roles","Role defaults"],["users","Individual overrides"]].map(([key,label])=><button key={key} type="button" onClick={()=>setTab(key)} style={{ ...button, background:tab===key?"#073b56":"transparent",color:tab===key?"#fff":"#40596a",borderColor:tab===key?"#073b56":"transparent" }}>{label}</button>)}
    </div>
    {error && <div role="alert" style={{ ...panel, borderColor:"#f1c7c4",background:"#fff5f4",color:"#a52c26",marginBottom:14 }}>{error}</div>}
    {notice && <div role="status" style={{ ...panel, borderColor:"#bfe4cf",background:"#f2fbf5",color:"#17633a",marginBottom:14 }}>{notice}</div>}
    {loading ? <div style={panel}>Loading permissions…</div> : <>
      {tab==="departments" && <section style={panel}>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginBottom:16 }}>
          <div><h2 style={{margin:0,fontSize:18}}>Department defaults</h2><p style={{margin:"5px 0 0",fontSize:13,color:"#718391"}}>No access hides the module from the sidebar; View or Edit makes it visible.</p></div>
          <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
            <select value={selectedDepartment} onChange={e=>setSelectedDepartment(e.target.value)} style={{padding:"9px 12px",border:"1px solid #d8e0e7",borderRadius:8,minWidth:180}}>{departmentRows.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>
            <button type="button" style={primary} disabled={saving||!selectedDepartment} onClick={saveDepartment}><Save size={15}/>{saving?"Saving…":"Save defaults"}</button>
          </div>
        </div>
        <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{textAlign:"left",color:"#718391",borderBottom:"1px solid #e6ebef"}}><th style={{padding:"11px 8px"}}>CRM module</th><th style={{padding:"11px 8px"}}>Area</th><th style={{padding:"11px 8px",width:190}}>Default access</th><th style={{padding:"11px 8px",width:170}}>Sidebar visibility</th></tr></thead>
          <tbody>{filteredModules.map(m=><tr key={m.id} style={{borderBottom:"1px solid #edf0f3"}}><td style={{padding:"11px 8px",fontWeight:650}}>{m.name}</td><td style={{padding:"11px 8px",color:"#718391"}}>{m.department_key?.replace(/_/g," ")||"General"}</td><td style={{padding:"7px 8px"}}>{accessSelect(`dept:${selectedDepartment}`,m.id)}</td><td style={{padding:"11px 8px",color:(draft[`dept:${selectedDepartment}`]?.[m.id]||"none")==="none"?"#9b4b42":"#26734d",fontWeight:600}}>{sidebarStatus(draft[`dept:${selectedDepartment}`]?.[m.id]||"none")}</td></tr>)}</tbody>
        </table></div>
      </section>}
      {tab==="roles" && <section style={panel}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginBottom:16}}>
          <div><h2 style={{margin:0,fontSize:18}}>Role defaults</h2><p style={{margin:"5px 0 0",fontSize:13,color:"#718391"}}>No access hides the module from the sidebar; View or Edit makes it visible for this role.</p></div>
          <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><select value={selectedRole} onChange={e=>setSelectedRole(e.target.value)} style={{padding:"9px 12px",border:"1px solid #d8e0e7",borderRadius:8,minWidth:190}}>{roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select><button type="button" style={primary} disabled={saving||!selectedRole} onClick={saveRole}><Save size={15}/>{saving?"Saving…":"Save role defaults"}</button></div>
        </div>
        <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}><thead><tr style={{textAlign:"left",color:"#718391",borderBottom:"1px solid #e6ebef"}}><th style={{padding:"11px 8px"}}>CRM module</th><th style={{padding:"11px 8px"}}>Area</th><th style={{padding:"11px 8px"}}>Role access</th><th style={{padding:"11px 8px"}}>Sidebar visibility</th></tr></thead><tbody>{filteredModules.map(m=><tr key={m.id} style={{borderBottom:"1px solid #edf0f3"}}><td style={{padding:"11px 8px",fontWeight:650}}>{m.name}</td><td style={{padding:"11px 8px",color:"#718391"}}>{m.department_key?.replace(/_/g," ")||"General"}</td><td style={{padding:"7px 8px"}}>{accessSelect(`role:${selectedRole}`,m.id)}</td><td style={{padding:"11px 8px",color:(draft[`role:${selectedRole}`]?.[m.id]||"none")==="none"?"#9b4b42":"#26734d",fontWeight:600}}>{sidebarStatus(draft[`role:${selectedRole}`]?.[m.id]||"none")}</td></tr>)}</tbody></table></div>
      </section>}
      {tab==="users" && <section style={panel}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginBottom:16}}>
          <div><h2 style={{margin:0,fontSize:18}}>Individual overrides</h2><p style={{margin:"5px 0 0",fontSize:13,color:"#718391"}}>Overrides take priority over department and role defaults. Choose No access to explicitly remove inherited access.</p></div>
          <button type="button" style={primary} disabled={saving||!selectedUser} onClick={saveUser}><Save size={15}/>{saving?"Saving…":"Save user overrides"}</button>
        </div>
        <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",marginBottom:14}}>
          <select value={selectedUser} onChange={e=>setSelectedUser(e.target.value)} style={{padding:"9px 12px",border:"1px solid #d8e0e7",borderRadius:8,minWidth:280}}>{users.map(u=><option key={u.id} value={u.id}>{u.full_name||u.display_name||u.email||u.id}</option>)}</select>
          <div style={{fontSize:13,color:"#718391"}}>{currentUser?.department||"No department"} · {currentUser?.role||"No role"}</div>
        </div>
        <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}><thead><tr style={{textAlign:"left",color:"#718391",borderBottom:"1px solid #e6ebef"}}><th style={{padding:"11px 8px"}}>CRM module</th><th style={{padding:"11px 8px"}}>Inherited default</th><th style={{padding:"11px 8px"}}>Individual override</th><th style={{padding:"11px 8px"}}>Sidebar visibility</th></tr></thead><tbody>{filteredModules.map(m=>{const inherited = draft[`dept:${departmentRows.find(d=>keyFor(d.name)===keyFor(currentUser?.department))?.id}`]?.[m.id] || "none";const override=draft[`user:${selectedUser}`]?.[m.id]||"";return <tr key={m.id} style={{borderBottom:"1px solid #edf0f3"}}><td style={{padding:"11px 8px",fontWeight:650}}>{m.name}</td><td style={{padding:"11px 8px",color:"#718391"}}>{inherited||"No access"}</td><td style={{padding:"7px 8px"}}><select value={override} onChange={e=>setAccess(`user:${selectedUser}`,m.id,e.target.value)} style={{minWidth:170,border:"1px solid #d8e0e7",borderRadius:8,padding:"8px 10px",background:"#fff"}}><option value="">Use inherited default</option>{accessOptions.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></td><td style={{padding:"11px 8px",color:(override||inherited)==="none"?"#9b4b42":"#26734d",fontWeight:600}}>{sidebarStatus(override||inherited)}</td></tr>})}</tbody></table></div>
      </section>}
    </>}
    <div style={{marginTop:14,fontSize:12,color:"#778894",display:"flex",gap:8,alignItems:"center"}}><Eye size={14}/> These settings are being configured centrally. Existing CRM access rules remain in place until the new permissions are connected to each CRM module.</div>
  </div>
}
