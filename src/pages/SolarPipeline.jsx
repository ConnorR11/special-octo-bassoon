import React, { useCallback, useEffect, useMemo, useState } from "react"
import { RefreshCw, Search, Sun, FileCheck, ClipboardCheck, CalendarDays, HardHat, Zap, ChevronRight, AlertCircle } from "lucide-react"
import { supabase } from "../lib/supabase"

const PAGE_SIZE = 50
const SURVEY_PHOTO_SECTIONS = ["Front of Property","Rear of Property","Side of Property","Close Up of Consumer Unit","Close Up of Electricity Meter","Close Up of Cut Out","Wide Of Consumer Unit","Loft Access Point","Loft Roof Truss","Internal DC Route","External DC Route","Proposed Inverter Location","Proposed Battery Location","Proposed Canopy Location","Proposed Panel Layout","Alternative Roof Elevations","Existing Solar Equipment","Existing EV Charger","High Electrical Usage Items","Shading Issues"]

const panel = { background: "#fff", border: "1px solid #e1e7ee", borderRadius: 12, boxShadow: "0 2px 8px rgba(15,23,42,.04)" }
const th = { padding: "11px 13px", textAlign: "left", color: "#64748b", fontSize: 10, textTransform: "uppercase", letterSpacing: ".04em", borderBottom: "1px solid #e8edf2", whiteSpace: "nowrap" }
const td = { padding: "8px 9px", borderBottom: "1px solid #edf1f5", borderRight:"1px solid #edf1f5", fontSize: 12, verticalAlign: "middle" }
function StatusPill({state,label,detail}) { const styles = state==="done" ? {background:"#e3f3e5",color:"#16803c"} : state==="partial" ? {background:"#fff2cf",color:"#946200"} : state==="empty" ? {background:"#ffe5e5",color:"#d93030"} : {background:"#e9f0f4",color:"#28719a"}; return <span title={detail} style={{display:"inline-flex",alignItems:"center",padding:"4px 8px",borderRadius:20,fontSize:10,fontWeight:650,whiteSpace:"nowrap",...styles}}>{label}</span> }

function dateLabel(value) {
  if (!value) return "—"
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
}
function dateTimeLabel(value) { if (!value) return "—"; const d = new Date(value); return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-GB", { day:"2-digit", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" }) }
function money(value) {
  const n = Number(value)
  return Number.isFinite(n) && n ? n.toLocaleString("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }) : "—"
}
function isSolar(deal) {
  return /solar|photovoltaic|\bpv\b/i.test(String(deal.product || "") + " " + String(deal.pipedrive_data?.product || ""))
}

const MILESTONES=[
{key:"sold",label:"Job sold"},{key:"sales_survey",label:"Sales survey uploaded"},{key:"technical_survey",label:"Technical survey uploaded"},{key:"cover_called",label:"Cover called"},{key:"epvs",label:"EPVS application completed"},{key:"installation_booked",label:"Booked for installation"},{key:"product_ordered",label:"Product ordered"},{key:"installation_complete",label:"Installation takes place"},{key:"dno_submitted",label:"DNO application submitted"},{key:"handover_sent",label:"Handover pack sent out"},{key:"export_mpan_sent",label:"Export MPAN sent out"},{key:"napit_signed",label:"NAPIT sign off"}
]
const panel={background:"#fff",border:"1px solid #e1e7ee",borderRadius:13,boxShadow:"0 2px 8px rgba(15,23,42,.04)"}
const dateLabel=v=>{if(!v)return "—";const d=new Date(v);return Number.isNaN(d.getTime())?"—":d.toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"})}
const money=v=>Number.isFinite(Number(v))?Number(v).toLocaleString("en-GB",{style:"currency",currency:"GBP",maximumFractionDigits:0}):"—"
const isSolar=d=>/solar|photovoltaic|\bpv\b/i.test(String(d.product||"")+" "+String(d.pipedrive_data?.product||""))
const statusStyle=s=>s==="Complete"?{background:"#e6f5eb",color:"#187443",border:"1px solid #bce5ca"}:s==="In Progress"?{background:"#fff5dc",color:"#946200",border:"1px solid #f3df9f"}:{background:"#f1f3f6",color:"#687385",border:"1px solid #e0e5eb"}
function Status({status}){return <span style={{display:"inline-flex",borderRadius:20,padding:"4px 8px",fontSize:10,fontWeight:750,whiteSpace:"nowrap",...statusStyle(status)}}>{status}</span>}
function detectMilestones(deal,docs,answers,epvs,dno,napit,units){
 const hasDoc=(...cats)=>docs.some(x=>cats.includes(x.category))
 const hasAnswers=Object.values(answers||{}).some(v=>String(v??"").trim())
 const epvsState=String(epvs?.status||"").toLowerCase()
 const epvsComplete=epvsState.includes("validat")||epvsState==="registered"||epvsState==="audited"
 const dnoSubmitted=Boolean(dno?.submitted_at||["submitted","approved"].includes(String(dno?.status||"").toLowerCase()))
 const ordered=units.filter(x=>x.ordered_date||x.supplier)
 const booked=deal.installation_start_date||deal.installation_roof_start_date||deal.installation_electrics_start_date
 const mpan=Boolean(dno?.export_mpan||dno?.export_mpan_received_at||dno?.export_mpan_confirmed_at)
 const napitDone=Boolean(napit?.sign_off_date&&String(napit.traffic_light||"").toLowerCase()==="green")
 return {
 sold:deal.sale_date?{status:"Complete",date:deal.sale_date,source:"Deal sale date"}:null,
 sales_survey:hasDoc("survey_pdf")?{status:"Complete",date:docs.filter(x=>x.category==="survey_pdf").map(x=>x.created_at).filter(Boolean).sort().at(-1),source:"Survey PDF uploaded"}:null,
 technical_survey:(hasAnswers||hasDoc("survey_photos","survey_video"))?{status:"Complete",source:"Technical survey answers / photos / video found"}:null,
 cover_called:null,
 epvs:epvs?{status:epvsComplete?"Complete":"In Progress",date:epvs.epvs_updated_at||epvs.epvs_created_at,source:epvs.status||"EPVS record found"}:null,
 installation_booked:booked?{status:"Complete",date:booked,source:"Installation date recorded"}:null,
 product_ordered:ordered.length?{status:"Complete",date:ordered.map(x=>x.ordered_date).filter(Boolean).sort().at(-1),source:ordered.length+" linked product unit(s)"}:null,
 installation_complete:deal.installation_completion_date?{status:"Complete",date:deal.installation_completion_date,source:"Installation completion date"}:null,
 dno_submitted:dno?{status:dnoSubmitted?"Complete":"In Progress",date:dno.submitted_at,source:dno.status||"DNO application record found"}:null,
 handover_sent:null,
 export_mpan_sent:mpan?{status:"Complete",date:dno.export_mpan_received_at||dno.export_mpan_confirmed_at,source:"Export MPAN recorded on DNO application"}:null,
 napit_signed:napit?{status:napitDone?"Complete":napit.sign_off_date?"In Progress":"Not Found",date:napit.sign_off_date,source:napit.traffic_light||"NAPIT record found"}:null
 }
}
export default function SolarPipeline({onSelectDeal}){
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[error,setError]=useState(""),[search,setSearch]=useState(""),[branch,setBranch]=useState("all"),[expanded,setExpanded]=useState({}),[saving,setSaving]=useState({}),[lastUpdated,setLastUpdated]=useState(null)
 const load=useCallback(async()=>{
  if(!supabase){setError("Supabase is not configured.");setLoading(false);return}
  setLoading(true);setError("")
  try{
   const {data:deals,error:de}=await supabase.from("deals").select("id,pipedrive_deal_id,contract_number,customer_name,phone,email,address,postcode,product,pipedrive_data,deal_value,net_value,balance_outstanding,salesperson,salesperson_name,sale_date,status,pipedrive_stage,estimated_payment_date,installation_start_date,installation_completion_date,fit_team_1,appointment_row_id,branch,installation_roof_start_date,installation_electrics_start_date").order("sale_date",{ascending:false}).limit(2000)
   if(de)throw de
   const solar=(deals||[]).filter(d=>isSolar(d)&&!/customer\s+cancelled|decline/i.test(String(d.status||"")+" "+String(d.pipedrive_stage||"")+" "+String(d.pipedrive_data?.status||"")+" "+String(d.pipedrive_data?.stage||"")))
   const ids=solar.map(d=>String(d.id)),contracts=solar.map(d=>d.contract_number).filter(Boolean)
   const [dr,ar,er,nr,sr,ur,mr]=await Promise.all([
    ids.length?supabase.from("deal_documents").select("deal_id,category,file_name,created_at").in("deal_id",ids):Promise.resolve({data:[],error:null}),
    ids.length?supabase.from("deal_survey_answers").select("deal_id,answers").in("deal_id",ids):Promise.resolve({data:[],error:null}),
    ids.length?supabase.from("epvs_submissions").select("linked_deal_id,status,epvs_created_at,epvs_updated_at,last_activity_at").in("linked_deal_id",ids):Promise.resolve({data:[],error:null}),
    ids.length?supabase.from("dno_applications").select("deal_id,status,submitted_at,export_mpan,export_mpan_received_at,export_mpan_confirmed_at,updated_at,created_at").in("deal_id",ids).order("updated_at",{ascending:false}):Promise.resolve({data:[],error:null}),
    ids.length?supabase.from("napit_signoffs").select("deal_id,traffic_light,sign_off_date,updated_at").in("deal_id",ids).not("deal_id","is",null).order("sign_off_date",{ascending:false}):Promise.resolve({data:[],error:null}),
    contracts.length?supabase.from("units").select("UUID,appointment_id,contract_number,supplier,ordered_date,unit_type").in("contract_number",contracts):Promise.resolve({data:[],error:null}),
    ids.length?supabase.from("solar_pipeline_milestones").select("deal_id,milestone_key,status,completed_at,notes").in("deal_id",ids):Promise.resolve({data:[],error:null})
   ])
   for(const r of [dr,ar,er,nr,sr,ur,mr])if(r.error)throw r.error
   const docs=new Map(),answers=new Map(),epvs=new Map(),dnos=new Map(),napits=new Map(),manual=new Map()
   ;(dr.data||[]).forEach(x=>{const k=String(x.deal_id);if(!docs.has(k))docs.set(k,[]);docs.get(k).push(x)})
   ;(ar.data||[]).forEach(x=>answers.set(String(x.deal_id),x.answers||{}))
   ;(er.data||[]).forEach(x=>{const k=String(x.linked_deal_id),old=epvs.get(k);if(!old||String(x.last_activity_at||x.epvs_updated_at||x.epvs_created_at||"")>String(old.last_activity_at||old.epvs_updated_at||old.epvs_created_at||""))epvs.set(k,x)})
   ;(nr.data||[]).forEach(x=>{const k=String(x.deal_id);if(!dnos.has(k))dnos.set(k,x)})
   ;(sr.data||[]).forEach(x=>{const k=String(x.deal_id);if(!napits.has(k))napits.set(k,x)})
   ;(mr.data||[]).forEach(x=>{const k=String(x.deal_id);if(!manual.has(k))manual.set(k,{});manual.get(k)[x.milestone_key]=x})
   const mapped=solar.map(deal=>{
    const id=String(deal.id),ds=docs.get(id)||[],ep=epvs.get(id)||null,dno=dnos.get(id)||null,napit=napits.get(id)||null
    const units=(ur.data||[]).filter(u=>(deal.contract_number&&u.contract_number===deal.contract_number)||(deal.appointment_row_id&&u.appointment_id===deal.appointment_row_id))
    const detected=detectMilestones(deal,ds,answers.get(id)||{},ep,dno,napit,units),saved=manual.get(id)||{}
    const milestones=MILESTONES.map(m=>{const raw=detected[m.key],auto=raw&&raw.status!=="Not Found"?raw:null,man=saved[m.key];return {...m,status:auto?.status||man?.status||"Not Found",date:auto?.date||man?.completed_at||null,source:auto?.source||man?.notes||raw?.source||"Manual entry required",automatic:Boolean(auto),notes:man?.notes||""}})
    return {...deal,milestones,epvs:ep,dno,napit,branch:deal.branch||"Unassigned"}
   })
   setRows(mapped);setLastUpdated(new Date())
  }catch(e){console.error("Unable to load solar pipeline:",e);setError(e?.message||"Unable to load Solar Pipeline.")}
  finally{setLoading(false);setRefreshing(false)}
 },[])
 useEffect(()=>{load()},[load])
 const branches=useMemo(()=>[...new Set(rows.map(r=>r.branch).filter(Boolean))].sort(),[rows])
 const filtered=useMemo(()=>{const q=search.trim().toLowerCase();return rows.filter(r=>(!q||[r.customer_name,r.postcode,r.address,r.contract_number,r.salesperson_name,r.salesperson].some(v=>String(v||"").toLowerCase().includes(q)))&&(branch==="all"||r.branch===branch))},[rows,search,branch])
 const totals=useMemo(()=>({jobs:rows.length,complete:rows.filter(r=>r.milestones.every(m=>m.status==="Complete")).length,missing:rows.reduce((n,r)=>n+r.milestones.filter(m=>m.status==="Not Found").length,0),balance:rows.reduce((n,r)=>n+(Number(r.balance_outstanding)||0),0)}),[rows])
 const updateMilestone=async(deal,key,status)=>{
  const row=rows.find(r=>r.id===deal.id),m=row?.milestones.find(x=>x.key===key);if(!m||m.automatic)return
  const token=deal.id+":"+key;setSaving(s=>({...s,[token]:true}))
  const completedAt=status==="Complete"?(m.date||new Date().toISOString().slice(0,10)):null
  const payload={deal_id:deal.id,milestone_key:key,status,completed_at:completedAt,notes:m.notes||"",updated_at:new Date().toISOString()}
  const {error:e}=await supabase.from("solar_pipeline_milestones").upsert(payload,{onConflict:"deal_id,milestone_key"})
  if(e){setError(e.message);setSaving(s=>({...s,[token]:false}));return}
  setRows(current=>current.map(r=>r.id!==deal.id?r:{...r,milestones:r.milestones.map(x=>x.key!==key?x:{...x,status,date:completedAt})}))
  setSaving(s=>({...s,[token]:false}))
 }
 return <section style={{padding:"24px 26px 42px",background:"#f6f8fb",minHeight:"100%",boxSizing:"border-box",color:"#17212b"}}><div style={{maxWidth:1700,margin:"0 auto"}}>
  <div style={{background:"linear-gradient(110deg,#142f55,#245b91)",borderRadius:14,padding:"21px 24px",color:"#fff",display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,flexWrap:"wrap",marginBottom:17}}>
   <div style={{display:"flex",alignItems:"center",gap:14}}><div style={{width:46,height:46,borderRadius:12,background:"rgba(255,255,255,.13)",display:"grid",placeItems:"center"}}><Sun size={24}/></div><div><div style={{fontSize:10,letterSpacing:".12em",fontWeight:800,opacity:.8}}>HOMESHIELD · WORK IN PROGRESS</div><h1 style={{margin:"4px 0",fontSize:25}}>Solar Pipeline</h1><div style={{fontSize:12,opacity:.85}}>Solar jobs from sale through to NAPIT sign off · Automatically detected where CRM data exists</div></div></div>
   <button onClick={()=>{setRefreshing(true);load()}} disabled={loading} style={{height:38,border:"1px solid rgba(255,255,255,.35)",borderRadius:8,background:"rgba(255,255,255,.12)",color:"#fff",padding:"0 13px",display:"inline-flex",alignItems:"center",gap:7,cursor:"pointer",fontWeight:700,fontSize:11}}><RefreshCw size={14}/> Refresh</button>
  </div>
  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(155px,1fr))",gap:11,marginBottom:14}}>{[["Solar jobs",totals.jobs],["Fully completed",totals.complete],["Milestones Not Found",totals.missing],["Outstanding balance",money(totals.balance)]].map(([l,v])=><div key={l} style={{...panel,padding:15}}><div style={{fontSize:11,color:"#667085"}}>{l}</div><div style={{fontSize:23,fontWeight:850,color:"#173454",marginTop:6}}>{v}</div></div>)}</div>
  <div style={{...panel,padding:12,display:"flex",gap:9,alignItems:"center",flexWrap:"wrap",marginBottom:14}}><div style={{position:"relative",flex:"1 1 260px"}}><Search size={15} style={{position:"absolute",left:10,top:11,color:"#98a2b3"}}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customer, contract, postcode…" style={{height:37,width:"100%",boxSizing:"border-box",border:"1px solid #d8e0e8",borderRadius:8,padding:"0 10px 0 32px",fontSize:12}}/></div><select value={branch} onChange={e=>setBranch(e.target.value)} style={{height:37,minWidth:150,border:"1px solid #d8e0e8",borderRadius:8,padding:"0 10px",background:"#fff",fontSize:12}}><option value="all">All branches</option>{branches.map(b=><option key={b}>{b}</option>)}</select><span style={{fontSize:11,color:"#667085",marginLeft:"auto"}}>{lastUpdated?"Updated "+lastUpdated.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"}):""}</span></div>
  {error&&<div style={{marginBottom:13,padding:12,borderRadius:8,background:"#fff1f2",border:"1px solid #fecaca",color:"#b42318",fontSize:12}}><AlertCircle size={14} style={{verticalAlign:"middle",marginRight:6}}/>{error}</div>}
  {loading?<div style={{...panel,padding:40,textAlign:"center",color:"#667085"}}>Loading solar jobs…</div>:filtered.length===0?<div style={{...panel,padding:40,textAlign:"center",color:"#667085"}}>No solar jobs match this search.</div>:<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(min(100%,390px),1fr))",gap:13}}>
   {filtered.map(row=>{const done=row.milestones.filter(m=>m.status==="Complete").length,pct=Math.round(done/MILESTONES.length*100),next=row.milestones.find(m=>m.status!=="Complete"),open=Boolean(expanded[row.id]);return <article key={row.id} style={{...panel,overflow:"hidden"}}>
    <div style={{padding:"15px 16px 12px",borderBottom:"1px solid #edf0f4"}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:10}}><div style={{minWidth:0,flex:1}}><div style={{fontSize:14,fontWeight:850,color:"#172b4d"}}>{row.customer_name||"Unnamed customer"}</div><div style={{fontSize:11,color:"#667085",marginTop:5}}>{row.contract_number||"No contract"} · {row.postcode||"No postcode"}</div></div><button onClick={()=>onSelectDeal?.(row)} style={{border:"1px solid #dbe3ec",background:"#fff",borderRadius:7,padding:"6px 9px",fontSize:10,fontWeight:750,color:"#245b91",cursor:"pointer",whiteSpace:"nowrap"}}>Open deal <ChevronRight size={12} style={{verticalAlign:"middle"}}/></button></div>
     <div style={{display:"flex",gap:12,flexWrap:"wrap",fontSize:10,color:"#667085",marginTop:10}}><span>Sold: {dateLabel(row.sale_date)}</span><span>{row.salesperson_name||row.salesperson||"No salesperson"}</span><span>{row.branch}</span></div>
     <div style={{display:"flex",justifyContent:"space-between",marginTop:13,fontSize:10,color:"#667085"}}><span>{done} / {MILESTONES.length} complete</span><strong style={{color:"#173454"}}>{pct}%</strong></div><div style={{height:7,background:"#edf1f5",borderRadius:20,overflow:"hidden",marginTop:6}}><div style={{height:"100%",width:pct+"%",background:"#23834f",borderRadius:20}}/></div><div style={{fontSize:11,color:"#475467",marginTop:9}}>Next: <strong>{next?.label||"Pipeline complete"}</strong></div><div style={{fontSize:11,color:"#475467",marginTop:5}}>Outstanding balance: <strong>{money(row.balance_outstanding)}</strong></div>
    </div>
    <div style={{padding:"10px 15px 13px",display:"grid",gap:7}}>{row.milestones.map((m,i)=>{const token=row.id+":"+m.key,canEdit=!m.automatic;return <div key={m.key} style={{display:"grid",gridTemplateColumns:"22px minmax(0,1fr) auto",gap:8,alignItems:"center"}}><span style={{width:21,height:21,borderRadius:7,display:"grid",placeItems:"center",background:m.status==="Complete"?"#e6f5eb":m.status==="In Progress"?"#fff5dc":"#f1f3f6",color:m.status==="Complete"?"#187443":"#8290a2",fontSize:10,fontWeight:800}}>{m.status==="Complete"?"✓":i+1}</span><div style={{minWidth:0}}><div style={{fontSize:11,fontWeight:700,color:"#344054"}}>{m.label}</div><div style={{fontSize:9,color:"#98a2b3",marginTop:2}}>{m.date?dateLabel(m.date):m.source}</div></div>{canEdit?<select disabled={Boolean(saving[token])} value={m.status} onChange={e=>updateMilestone(row,m.key,e.target.value)} style={{maxWidth:116,width:"100%",height:28,border:"1px solid #dce3eb",borderRadius:7,padding:"0 5px",fontSize:10,background:"#fff",color:"#475467"}}><option>Not Found</option><option>In Progress</option><option>Complete</option></select>:<Status status={m.status}/>}</div>})}
     <button onClick={()=>setExpanded(v=>({...v,[row.id]:!v[row.id]}))} style={{marginTop:5,width:"100%",height:32,border:"1px solid #e1e7ee",borderRadius:7,background:"#f8fafc",fontSize:10,fontWeight:750,color:"#475467",cursor:"pointer"}}>{open?"Hide job details":"Show job details"}</button>
     {open&&<div style={{padding:11,background:"#f8fafc",borderRadius:8,fontSize:11,color:"#475467",display:"grid",gap:6}}><div><strong>Address:</strong> {row.address||"Not recorded"}</div><div><strong>Phone:</strong> {row.phone||"Not recorded"}</div><div><strong>Email:</strong> {row.email||"Not recorded"}</div><div><strong>Deal value:</strong> {money(row.deal_value)}</div><div><strong>Installation date:</strong> {dateLabel(row.installation_start_date)}</div><div><strong>EPVS:</strong> {row.epvs?.status||"Not Found"}</div><div><strong>DNO:</strong> {row.dno?.status||"Not Found"}</div><div><strong>NAPIT:</strong> {row.napit?.traffic_light||"Not Found"}</div></div>}
    </div>
   </article>})}
  </div>}
  <div style={{marginTop:12,fontSize:10,color:"#778397"}}>Green = detected complete · Amber = in progress · Grey = Not Found / awaiting manual update. Automatically detected milestones are read-only; milestones without a CRM source can be updated on the card.</div>
 </div></section>
}
