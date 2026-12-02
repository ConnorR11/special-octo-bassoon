import React, { useCallback, useEffect, useMemo, useState } from "react"
import { Search, RefreshCw, Plus, FileText, Link2, AlertCircle, CheckCircle2, Clock3, Send, X } from "lucide-react"
import { supabase } from "../lib/supabase"

const PAGE_SIZE = 30
const TYPES = [
  ["solar_pv", "Solar PV"], ["battery_storage", "Battery storage"],
  ["air_source_heat_pump", "Air source heat pump"], ["ev_charger", "EV charger"],
  ["multiple_technologies", "Multiple technologies"],
]
const STATUSES = [
  ["draft","Draft"],["awaiting_approval","Awaiting approval"],["submitted","Submitted"],
  ["in_review","In review"],["information_required","Information required"],["approved","Approved"],
  ["rejected","Rejected"],["ready_for_commissioning","Ready for commissioning"],
  ["commissioning_submitted","Commissioning submitted"],["commissioning_accepted","Commissioning accepted"],
  ["cancelled","Cancelled"],["submission_failed","Submission failed"],
]
const label = (items, value) => items.find(x => x[0] === value)?.[1] || value || "—"
const inputStyle = { width:"100%",padding:"10px 11px",border:"1px solid #d9e0e8",borderRadius:8,fontSize:13,boxSizing:"border-box",background:"#fff" }
const buttonStyle = { border:0,borderRadius:8,padding:"9px 12px",fontWeight:650,fontSize:12,cursor:"pointer",display:"inline-flex",alignItems:"center",gap:7 }
const cardStyle = { background:"#fff",border:"1px solid #e5eaf0",borderRadius:12,padding:16 }

export default function ENAApplications() {
  const [rows,setRows] = useState([])
  const [counts,setCounts] = useState({})
  const [deals,setDeals] = useState([])
  const [search,setSearch] = useState("")
  const [status,setStatus] = useState("all")
  const [page,setPage] = useState(0)
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState("")
  const [notice,setNotice] = useState("")
  const [showCreate,setShowCreate] = useState(false)
  const [dealSearch,setDealSearch] = useState("")
  const [dealLoading,setDealLoading] = useState(false)
  const [selectedDeal,setSelectedDeal] = useState(null)
  const [applicationType,setApplicationType] = useState("solar_pv")
  const [saving,setSaving] = useState(false)
  const [selected,setSelected] = useState(null)

  const load = useCallback(async () => {
    if (!supabase) return
    setLoading(true); setError("")
    try {
      const statusCounts = await Promise.all(STATUSES.map(async ([key]) => {
        const { count,error } = await supabase.from("ena_applications").select("id",{count:"exact",head:true}).eq("crm_status",key)
        if(error) throw error
        return [key,count || 0]
      }))
      setCounts(Object.fromEntries(statusCounts))
      let request = supabase.from("ena_applications")
        .select("id,deal_id,source,ena_application_reference,application_type,crm_status,ena_status,customer_name,postcode,dno_name,created_at,updated_at,submitted_at")
        .order("updated_at",{ascending:false})
        .range(page*PAGE_SIZE,(page+1)*PAGE_SIZE-1)
      if(status !== "all") request = request.eq("crm_status",status)
      if(search.trim()) {
        const term = search.trim().replace(/[%_]/g,"\\$&").replace(/,/g,"\\,")
        request = request.or(`customer_name.ilike.%${term}%,postcode.ilike.%${term}%,ena_application_reference.ilike.%${term}%`)
      }
      const {data,error} = await request
      if(error) throw error
      setRows(data || [])
    } catch(e) { setError(e.message || "Unable to load ENA applications.") }
    finally { setLoading(false) }
  },[page,status,search])

  useEffect(()=>{load()},[load])

  const searchDeals = async value => {
    setDealSearch(value); setSelectedDeal(null)
    if(!value.trim() || !supabase) { setDeals([]); return }
    setDealLoading(true)
    try {
      const term=value.trim().replace(/[%_]/g,"\\$&").replace(/,/g,"\\,")
      const {data,error}=await supabase.from("deals")
        .select("id,contract_number,customer_name,address,postcode,email,phone,product,deal_value,net_value,sale_date")
        .or(`customer_name.ilike.%${term}%,postcode.ilike.%${term}%,contract_number.ilike.%${term}%`)
        .order("sale_date",{ascending:false}).limit(12)
      if(error) throw error
      setDeals(data || [])
    } catch(e) { setError(e.message || "Unable to search deals.") }
    finally { setDealLoading(false) }
  }

  const createDraft = async () => {
    if(!selectedDeal || !supabase) return
    setSaving(true); setError(""); setNotice("")
    try {
      const {data:userData}=await supabase.auth.getUser()
      const {data:profile}=await supabase.from("profiles").select("id").eq("auth_user_id",userData.user.id).maybeSingle()
      const {data,error}=await supabase.from("ena_applications").insert({
        deal_id:selectedDeal.id,source:"crm",application_type:applicationType,crm_status:"draft",
        customer_name:selectedDeal.customer_name,customer_email:selectedDeal.email,customer_phone:selectedDeal.phone,
        installation_address:selectedDeal.address,postcode:selectedDeal.postcode,
        application_data:{deal_reference:selectedDeal.contract_number || null,deal_product:selectedDeal.product || null},
        created_by:profile?.id || null
      }).select("id").single()
      if(error) throw error
      await supabase.from("ena_application_events").insert({
        application_id:data.id,event_type:"draft_created",description:"Draft application created from Homeshield deal",
        actor_profile_id:profile?.id || null,event_data:{deal_id:selectedDeal.id}
      })
      setShowCreate(false); setSelected(data); setNotice("Draft created. Complete the technical information before requesting approval.")
      await load()
    } catch(e) { setError(e.message || "Unable to create draft.") }
    finally { setSaving(false) }
  }

  const saveApprovalRequest = async row => {
    if(!supabase) return
    setSaving(true); setError("")
    try {
      const {data:userData}=await supabase.auth.getUser()
      const {data:profile}=await supabase.from("profiles").select("id").eq("auth_user_id",userData.user.id).maybeSingle()
      const {error}=await supabase.from("ena_applications").update({crm_status:"awaiting_approval"}).eq("id",row.id).eq("crm_status","draft")
      if(error) throw error
      await supabase.from("ena_application_events").insert({application_id:row.id,event_type:"approval_requested",from_status:"draft",to_status:"awaiting_approval",description:"Application submitted for internal review",actor_profile_id:profile?.id || null})
      setNotice("Application moved to Awaiting approval. ENA submission is not enabled until the official API schema and credentials are configured.")
      setSelected(null); await load()
    } catch(e) { setError(e.message || "Unable to request approval.") }
    finally { setSaving(false) }
  }

  const summary = useMemo(()=>[
    ["Total",Object.values(counts).reduce((a,b)=>a+b,0)],
    ["Awaiting decision",(counts.submitted||0)+(counts.in_review||0)],
    ["Approved",counts.approved||0],
    ["Action required",(counts.information_required||0)+(counts.submission_failed||0)]
  ],[counts])

  return <section style={{maxWidth:1500,margin:"0 auto",padding:"8px 0 32px"}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:14,flexWrap:"wrap",marginBottom:20}}>
      <div><h1 style={{margin:0,fontSize:23,color:"#172033"}}>ENA Applications</h1><p style={{margin:"5px 0 0",fontSize:12,color:"#7b8794"}}>Create, review and manage electricity network connection applications.</p></div>
      <div style={{display:"flex",gap:8}}>
        <button style={{...buttonStyle,background:"#eef2f6",color:"#344054"}} onClick={load}><RefreshCw size={15}/> Refresh</button>
        <button style={{...buttonStyle,background:"#173b67",color:"#fff"}} onClick={()=>{setShowCreate(true);setSelectedDeal(null);setDealSearch("");setDeals([])}}><Plus size={15}/> New application</button>
      </div>
    </div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10,marginBottom:18}}>
      {summary.map(([name,value])=><div key={name} style={cardStyle}><div style={{fontSize:11,color:"#7b8794"}}>{name}</div><div style={{fontSize:25,fontWeight:750,color:"#172033",marginTop:5}}>{value}</div></div>)}
    </div>
    {notice && <div style={{padding:12,background:"#eff8ff",color:"#175cd3",borderRadius:9,fontSize:12,marginBottom:12}}>{notice}<button onClick={()=>setNotice("")} style={{float:"right",border:0,background:"transparent",cursor:"pointer"}}><X size={14}/></button></div>}
    {error && <div style={{padding:12,background:"#fff1f0",color:"#b42318",borderRadius:9,fontSize:12,marginBottom:12}}><AlertCircle size={14} style={{verticalAlign:"middle",marginRight:6}}/>{error}</div>}
    <div style={{...cardStyle,padding:0,overflow:"hidden"}}>
      <div style={{padding:14,display:"flex",gap:10,flexWrap:"wrap",borderBottom:"1px solid #edf0f4"}}>
        <div style={{position:"relative",flex:"1 1 260px"}}><Search size={15} style={{position:"absolute",left:11,top:11,color:"#98a2b3"}}/><input value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} placeholder="Search customer, postcode or ENA reference" style={{...inputStyle,paddingLeft:34}}/></div>
        <select value={status} onChange={e=>{setStatus(e.target.value);setPage(0)}} style={{...inputStyle,width:220}}><option value="all">All statuses</option>{STATUSES.map(([key,name])=><option key={key} value={key}>{name}</option>)}</select>
      </div>
      <div style={{overflowX:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:12,minWidth:850}}>
          <thead><tr style={{background:"#f8fafc",textAlign:"left",color:"#667085"}}>{["Customer","Postcode","Technology","ENA reference","CRM status","ENA status","Updated"].map(x=><th key={x} style={{padding:"11px 13px",fontWeight:650}}>{x}</th>)}</tr></thead>
          <tbody>
            {loading ? <tr><td colSpan="7" style={{padding:30,textAlign:"center",color:"#667085"}}>Loading applications…</td></tr> :
              rows.length===0 ? <tr><td colSpan="7" style={{padding:34,textAlign:"center",color:"#667085"}}><FileText size={22} style={{display:"block",margin:"0 auto 8px",opacity:.5}}/>No applications found. Create a draft from a Homeshield deal to get started.</td></tr> :
              rows.map(row=><tr key={row.id} onClick={()=>setSelected(row)} style={{borderTop:"1px solid #edf0f4",cursor:"pointer"}} onMouseEnter={e=>e.currentTarget.style.background="#fafcff"} onMouseLeave={e=>e.currentTarget.style.background="#fff"}>
                <td style={{padding:"12px 13px",fontWeight:650,color:"#1d2939"}}>{row.customer_name || "Unnamed customer"}{row.source==="ena_import"&&<span style={{marginLeft:6,fontSize:9,color:"#175cd3"}}>IMPORTED</span>}</td>
                <td style={{padding:"12px 13px"}}>{row.postcode || "—"}</td><td style={{padding:"12px 13px"}}>{label(TYPES,row.application_type)}</td>
                <td style={{padding:"12px 13px"}}>{row.ena_application_reference || "Not assigned"}</td><td style={{padding:"12px 13px"}}>{label(STATUSES,row.crm_status)}</td>
                <td style={{padding:"12px 13px"}}>{row.ena_status || "—"}</td><td style={{padding:"12px 13px",whiteSpace:"nowrap"}}>{new Date(row.updated_at).toLocaleDateString("en-GB")}</td>
              </tr>)
            }
          </tbody>
        </table>
      </div>
      <div style={{padding:12,display:"flex",justifyContent:"space-between",alignItems:"center",borderTop:"1px solid #edf0f4",fontSize:11,color:"#667085"}}><span>Page {page+1}</span><div style={{display:"flex",gap:7}}><button disabled={page===0||loading} onClick={()=>setPage(p=>p-1)} style={{...buttonStyle,background:"#f2f4f7",color:"#344054",opacity:page===0?.45:1}}>Previous</button><button disabled={rows.length<PAGE_SIZE||loading} onClick={()=>setPage(p=>p+1)} style={{...buttonStyle,background:"#f2f4f7",color:"#344054",opacity:rows.length<PAGE_SIZE?.45:1}}>Next</button></div></div>
    </div>
    {showCreate && <div style={{position:"fixed",inset:0,background:"rgba(16,24,40,.45)",zIndex:1200,display:"grid",placeItems:"center",padding:18}}><div style={{...cardStyle,width:"min(620px,100%)",maxHeight:"85vh",overflow:"auto",boxShadow:"0 20px 60px rgba(0,0,0,.2)"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><h2 style={{margin:0,fontSize:18}}>New ENA application</h2><button onClick={()=>setShowCreate(false)} style={{border:0,background:"transparent",cursor:"pointer"}}><X size={18}/></button></div>
      <p style={{fontSize:12,color:"#667085"}}>Select the existing Homeshield deal this application relates to.</p>
      <input value={dealSearch} onChange={e=>searchDeals(e.target.value)} placeholder="Search customer, postcode or contract number" style={inputStyle}/>
      {dealLoading&&<p style={{fontSize:12,color:"#667085"}}>Searching deals…</p>}
      <div style={{maxHeight:230,overflow:"auto",marginTop:8}}>
        {deals.map(deal=><button key={deal.id} onClick={()=>setSelectedDeal(deal)} style={{display:"block",width:"100%",textAlign:"left",padding:11,border:"1px solid "+(selectedDeal?.id===deal.id?"#175cd3":"#eaecf0"),background:selectedDeal?.id===deal.id?"#eff8ff":"#fff",borderRadius:8,marginBottom:6,cursor:"pointer"}}><strong style={{fontSize:12}}>{deal.customer_name}</strong><div style={{fontSize:11,color:"#667085",marginTop:3}}>{deal.contract_number || "No contract number"} · {deal.postcode || "No postcode"} · {deal.product || "Unspecified product"}</div></button>)}
      </div>
      {selectedDeal&&<div style={{marginTop:12,padding:11,background:"#f8fafc",borderRadius:8,fontSize:12}}>Selected: <strong>{selectedDeal.customer_name}</strong></div>}
      <label style={{display:"block",fontSize:12,fontWeight:650,margin:"14px 0 6px"}}>Application technology</label>
      <select value={applicationType} onChange={e=>setApplicationType(e.target.value)} style={inputStyle}>{TYPES.map(([key,name])=><option key={key} value={key}>{name}</option>)}</select>
      <div style={{display:"flex",justifyContent:"flex-end",gap:8,marginTop:18}}><button onClick={()=>setShowCreate(false)} style={{...buttonStyle,background:"#f2f4f7",color:"#344054"}}>Cancel</button><button disabled={!selectedDeal||saving} onClick={createDraft} style={{...buttonStyle,background:"#173b67",color:"#fff",opacity:!selectedDeal||saving?.5:1}}>{saving?"Creating…":"Create draft"}</button></div>
    </div></div>}
    {selected && <div style={{position:"fixed",inset:0,background:"rgba(16,24,40,.45)",zIndex:1200,display:"grid",placeItems:"center",padding:18}}><div style={{...cardStyle,width:"min(560px,100%)",maxHeight:"85vh",overflow:"auto",boxShadow:"0 20px 60px rgba(0,0,0,.2)"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><h2 style={{margin:0,fontSize:18}}>Application overview</h2><button onClick={()=>setSelected(null)} style={{border:0,background:"transparent",cursor:"pointer"}}><X size={18}/></button></div>
      <div style={{marginTop:14,display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,fontSize:12}}>
        {[["Customer",selected.customer_name],["Postcode",selected.postcode],["Technology",label(TYPES,selected.application_type)],["ENA reference",selected.ena_application_reference],["CRM status",label(STATUSES,selected.crm_status)],["ENA status",selected.ena_status]].map(([k,v])=><div key={k}><div style={{color:"#667085",marginBottom:4}}>{k}</div><strong>{v||"—"}</strong></div>)}
      </div>
      <div style={{padding:12,background:"#fffaeb",borderRadius:8,fontSize:12,marginTop:18,color:"#93370d"}}><Clock3 size={15} style={{verticalAlign:"middle",marginRight:6}}/>ENA submission is deliberately disabled until the official application API schema, sandbox and credentials are configured.</div>
      {selected.crm_status==="draft"&&<div style={{display:"flex",justifyContent:"flex-end",marginTop:16}}><button disabled={saving} onClick={()=>saveApprovalRequest(selected)} style={{...buttonStyle,background:"#175cd3",color:"#fff"}}><CheckCircle2 size={15}/> Request internal approval</button></div>}
    </div></div>}
  </section>
}
