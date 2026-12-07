import React, { useCallback, useEffect, useMemo, useState } from "react"
import { RefreshCw, Search, Sun, FileCheck, ClipboardCheck, CalendarDays, HardHat, Zap, ChevronRight, AlertCircle } from "lucide-react"
import { supabase } from "../lib/supabase"

const MILESTONES=[
{key:"sales_survey",label:"Sales survey"},{key:"technical_survey",label:"Technical survey uploaded"},{key:"cover_called",label:"Cover called"},{key:"epvs",label:"EPVS application completed"},{key:"installation_booked",label:"Booked for installation"},{key:"product_ordered",label:"Product ordered"},{key:"installation_complete",label:"Installation complete"},{key:"balance",label:"Balance"},{key:"dno_submitted",label:"DNO application submitted"},{key:"handover_sent",label:"Handover pack sent out"},{key:"export_mpan_sent",label:"Export MPAN sent out"},{key:"napit_signed",label:"NAPIT sign off"}
]
const milestoneComplete=m=>m.status==="Complete"||m.status==="Paid"||(m.key==="epvs"&&/registered|validated/i.test(String(m.status)))||(m.key==="napit_signed"&&String(m.status).toLowerCase()==="green")
const nextMilestone=row=>row.milestones.find(m=>!milestoneComplete(m))||null
const panel={background:"#fff",border:"1px solid #e1e7ee",borderRadius:13,boxShadow:"0 2px 8px rgba(15,23,42,.04)"}
const dateLabel=v=>{if(!v)return "—";const d=new Date(v);return Number.isNaN(d.getTime())?"—":d.toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"})}
const money=v=>Number.isFinite(Number(v))?Number(v).toLocaleString("en-GB",{style:"currency",currency:"GBP",maximumFractionDigits:0}):"—"
const isSolar=d=>/solar|photovoltaic|\bpv\b/i.test(String(d.product||"")+" "+String(d.pipedrive_data?.product||""))
const statusStyle=s=>s==="Complete"||s==="Paid"||s==="Green"?{background:"#e6f5eb",color:"#187443",border:"1px solid #bce5ca"}:s==="In Progress"||s==="Amber"?{background:"#fff5dc",color:"#946200",border:"1px solid #f3df9f"}:s==="Outstanding"||s==="Red"?{background:"#fff0f0",color:"#b42318",border:"1px solid #f3c4c4"}:s==="Booked"?{background:"#e8f1ff",color:"#245b91",border:"1px solid #c7dcff"}:{background:"#f1f3f6",color:"#687385",border:"1px solid #e0e5eb"}
function Status({status,milestone}){const traffic=String(status||"").trim().toLowerCase();const napitStyle=milestone==="napit_signed"?(traffic==="green"?{background:"#e6f5eb",color:"#187443",border:"1px solid #bce5ca"}:traffic==="red"?{background:"#fff0f0",color:"#b42318",border:"1px solid #f3c4c4"}:traffic==="amber"||traffic==="orange"?{background:"#fff5dc",color:"#946200",border:"1px solid #f3df9f"}:statusStyle(status)):null;const epvsStyle=milestone==="epvs"?(String(status).toLowerCase()==="not submitted"?{background:"#fff0f0",color:"#b42318",border:"1px solid #f3c4c4"}:/registered|validated/i.test(String(status))?{background:"#e6f5eb",color:"#187443",border:"1px solid #bce5ca"}:{background:"#fff5dc",color:"#946200",border:"1px solid #f3df9f"}):statusStyle(status);const shown=milestone==="napit_signed"&&traffic!=="not found"?traffic.charAt(0).toUpperCase()+traffic.slice(1):status;return <span style={{display:"inline-flex",borderRadius:20,padding:"4px 8px",fontSize:10,fontWeight:750,whiteSpace:"nowrap",...(napitStyle||epvsStyle)}}>{shown}</span>}
function detectMilestones(deal,docs,answers,epvs,dno,napit){
 const hasDoc=(...cats)=>docs.some(x=>cats.includes(x.category))
 const surveyParts=[
  {label:"Video",found:hasDoc("survey_video")},
  {label:"Bill",found:hasDoc("electricity_bill_epvs_waiver")},
  {label:"Survey PDF",found:hasDoc("survey_pdf")}
 ]
 const foundSurveyParts=surveyParts.filter(x=>x.found)
 const latestSurveyDate=docs.filter(x=>["survey_video","electricity_bill_epvs_waiver","survey_pdf"].includes(x.category)).map(x=>x.created_at).filter(Boolean).sort().at(-1)
 const dnoSubmitted=Boolean(dno?.submitted_at||["submitted","approved"].includes(String(dno?.status||"").toLowerCase()))
 const installationStart=deal.installation_start_date
 const installationCompletion=deal.installation_completion_date
 const today=new Date().toLocaleDateString("en-CA")
 const installationStatus=installationCompletion?"Complete":installationStart?(String(installationStart).slice(0,10)>today?"Booked":"In Progress"):null
 const installationDate=installationCompletion||installationStart
 const mpan=Boolean(dno?.export_mpan||dno?.export_mpan_received_at||dno?.export_mpan_confirmed_at)
 const napitDone=Boolean(napit?.sign_off_date&&String(napit.traffic_light||"").toLowerCase()==="green")
 return {
 sales_survey:foundSurveyParts.length?{status:foundSurveyParts.length===3?"Complete":"In Progress",date:latestSurveyDate,source:foundSurveyParts.map(x=>x.label).join(", ")+` (${foundSurveyParts.length}/3 found)`}:null,
 technical_survey:null,
 cover_called:null,
 epvs:{status:epvs?(epvs.status||"Application found"):"Not Submitted",date:epvs?.epvs_updated_at||epvs?.epvs_created_at||null,source:epvs?"EPVS application status":"No EPVS application found"},

 product_ordered:null,
 installation_booked:installationStart?{status:"Complete",date:installationStart,source:"Installation start date recorded"}:null,
 installation_complete:installationCompletion?{status:"Complete",date:installationCompletion,source:"Installation completion date recorded"}:null,
 balance:{status:deal.balance_outstanding!==null&&deal.balance_outstanding!==undefined&&deal.balance_outstanding!==""&&Number(deal.balance_outstanding)<=0?"Paid":"Outstanding",source:deal.balance_outstanding!==null&&deal.balance_outstanding!==undefined&&deal.balance_outstanding!==""?"Balance: "+money(deal.balance_outstanding):"Balance not recorded",value:deal.balance_outstanding!==null&&deal.balance_outstanding!==undefined&&deal.balance_outstanding!==""?money(deal.balance_outstanding):null},
 dno_submitted:{status:dno?(dnoSubmitted?"Complete":"In Progress"):"Not Submitted",date:dno?.submitted_at||null,source:dno?(dno.status||"DNO application record found"):"No DNO application found"},
 handover_sent:null,
 export_mpan_sent:dno?.export_mpan_received_at?{status:"Complete",date:dno.export_mpan_received_at,source:"Export MPAN date from DNO application"}:null,
 napit_signed:{status:(String(napit?.traffic_light||"").trim()?String(napit.traffic_light).trim().toLowerCase().replace(/^\\w/,c=>c.toUpperCase()):"Not Found"),date:napit?.sign_off_date||null,source:napit?.traffic_light?"NAPIT traffic light":"No NAPIT sign-off record"}
 }
}
export default function SolarPipelineKanban({onSelectDeal}){
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[error,setError]=useState(""),[search,setSearch]=useState(""),[branch,setBranch]=useState("all"),[nextFilter,setNextFilter]=useState("all"),[expanded,setExpanded]=useState({}),[saving,setSaving]=useState({}),[lastUpdated,setLastUpdated]=useState(null)
 const load=useCallback(async()=>{
  if(!supabase){setError("Supabase is not configured.");setLoading(false);return}
  setLoading(true);setError("")
  try{
   const dealSelect="id,pipedrive_deal_id,contract_number,customer_name,phone,email,address,postcode,product,pipedrive_data,deal_value,net_value,balance_outstanding,salesperson,salesperson_name,sale_date,status,pipedrive_stage,estimated_payment_date,installation_start_date,installation_completion_date,fit_team_1,appointment_row_id,branch,installation_roof_start_date,installation_electrics_start_date"
   const deals=[]
   for(let offset=0;;offset+=1000){
    const {data,error:de}=await supabase.from("deals").select(dealSelect).not("current_epvs_calculation","is",null).order("sale_date",{ascending:false}).range(offset,offset+999)
    if(de)throw de
    deals.push(...(data||[]))
    if(!data||data.length<1000)break
   }
   const solar=deals.filter(d=>isSolar(d)&&!/customer\s+cancelled|decline/i.test(String(d.status||"")+" "+String(d.pipedrive_stage||"")+" "+String(d.pipedrive_data?.status||"")+" "+String(d.pipedrive_data?.stage||"")))
   const ids=solar.map(d=>String(d.id))
   const fetchForIds=async(build)=>{
    const all=[]
    for(let start=0;start<ids.length;start+=150){
     const batch=ids.slice(start,start+150)
     for(let offset=0;;offset+=1000){
      const {data,error}=await build(batch).range(offset,offset+999)
      if(error)throw error
      all.push(...(data||[]))
      if(!data||data.length<1000)break
     }
    }
    return all
   }
   const [dr,ar,er,nr,sr,mr]=await Promise.all([
    fetchForIds(batch=>supabase.from("deal_documents").select("deal_id,category,file_name,created_at").in("deal_id",batch)),
    fetchForIds(batch=>supabase.from("deal_survey_answers").select("deal_id,answers").in("deal_id",batch)),
    fetchForIds(batch=>supabase.from("epvs_submissions").select("linked_deal_id,status,epvs_created_at,epvs_updated_at,last_activity_at").in("linked_deal_id",batch)),
    fetchForIds(batch=>supabase.from("dno_applications").select("deal_id,status,submitted_at,export_mpan,export_mpan_received_at,export_mpan_confirmed_at,updated_at,created_at").in("deal_id",batch).order("updated_at",{ascending:false})),
    fetchForIds(batch=>supabase.from("napit_signoffs").select("deal_id,traffic_light,sign_off_date,updated_at").in("deal_id",batch).not("deal_id","is",null).order("sign_off_date",{ascending:false})),
    fetchForIds(batch=>supabase.from("solar_pipeline_milestones").select("deal_id,milestone_key,status,completed_at,notes").in("deal_id",batch))
   ])
   const docs=new Map(),answers=new Map(),epvs=new Map(),dnos=new Map(),napits=new Map(),manual=new Map()
   ;(dr||[]).forEach(x=>{const k=String(x.deal_id);if(!docs.has(k))docs.set(k,[]);docs.get(k).push(x)})
   ;(ar||[]).forEach(x=>answers.set(String(x.deal_id),x.answers||{}))
   ;(er||[]).forEach(x=>{const k=String(x.linked_deal_id),old=epvs.get(k);if(!old||String(x.last_activity_at||x.epvs_updated_at||x.epvs_created_at||"")>String(old.last_activity_at||old.epvs_updated_at||old.epvs_created_at||""))epvs.set(k,x)})
   ;(nr||[]).forEach(x=>{const k=String(x.deal_id);if(!dnos.has(k))dnos.set(k,x)})
   ;(sr||[]).forEach(x=>{const k=String(x.deal_id);if(!napits.has(k))napits.set(k,x)})
   ;(mr||[]).forEach(x=>{const k=String(x.deal_id);if(!manual.has(k))manual.set(k,{});manual.get(k)[x.milestone_key]=x})
   const mapped=solar.map(deal=>{
    const id=String(deal.id),ds=docs.get(id)||[],ep=epvs.get(id)||null,dno=dnos.get(id)||null,napit=napits.get(id)||null
    const detected=detectMilestones(deal,ds,answers.get(id)||{},ep,dno,napit),saved=manual.get(id)||{}
    const milestones=MILESTONES.map(m=>{const raw=detected[m.key],forcedAuto=["sales_survey","napit_signed","installation_complete","dno_submitted","export_mpan_sent","installation_booked"].includes(m.key),auto=forcedAuto?raw:(raw&&raw.status!=="Not Found"?raw:null),man=saved[m.key];return {...m,status:auto?.status||man?.status||"Not Found",date:auto?.date||man?.completed_at||null,source:auto?.source||man?.notes||raw?.source||"Manual entry required",value:auto?.value||null,automatic:Boolean(auto)||forcedAuto,notes:man?.notes||""}})
    return {...deal,milestones,epvs:ep,dno,napit,branch:deal.branch||"Unassigned"}
   })
   setRows(mapped);setLastUpdated(new Date())
  }catch(e){console.error("Unable to load solar pipeline:",e);setError(e?.message||"Unable to load Solar Pipeline.")}
  finally{setLoading(false);setRefreshing(false)}
 },[])
 useEffect(()=>{load()},[load])
 const branches=useMemo(()=>[...new Set(rows.map(r=>r.branch).filter(Boolean))].sort(),[rows])
 const filtered=useMemo(()=>{const q=search.trim().toLowerCase();return rows.filter(r=>(!q||[r.customer_name,r.postcode,r.address,r.contract_number,r.salesperson_name,r.salesperson].some(v=>String(v||"").toLowerCase().includes(q)))&&(branch==="all"||r.branch===branch)&&(nextFilter==="all"||(nextFilter==="complete"?!nextMilestone(r):nextMilestone(r)?.key===nextFilter)))},[rows,search,branch,nextFilter])
 const totals=useMemo(()=>({jobs:rows.length,complete:rows.filter(r=>r.milestones.every(m=>m.status==="Complete")).length,missing:rows.reduce((n,r)=>n+r.milestones.filter(m=>m.status==="Not Found").length,0),balance:rows.reduce((n,r)=>n+(Number(r.balance_outstanding)||0),0)}),[rows])
 const weeklyAverages=useMemo(()=>{
  const weeks=new Map()
  rows.filter(r=>r.sale_date).forEach(r=>{
   const d=new Date(String(r.sale_date).slice(0,10)+"T12:00:00")
   if(Number.isNaN(d.getTime()))return
   d.setDate(d.getDate()-((d.getDay()+6)%7))
   const key=d.toISOString().slice(0,10)
   if(!weeks.has(key))weeks.set(key,{start:new Date(d),total:0,count:0})
   const w=weeks.get(key)
   w.total+=(r.milestones.filter(milestoneComplete).length/MILESTONES.length)*100
   w.count++
  })
  return [...weeks.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([key,w])=>({...w,key,average:w.total/w.count,label:w.start.toLocaleDateString("en-GB",{day:"2-digit",month:"short"})}))
 },[rows])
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
  <div style={{...panel,padding:16,marginBottom:14}}>
   <div style={{fontSize:14,fontWeight:850,color:"#173454"}}>Average pipeline completion by sold week</div>
   <div style={{fontSize:10,color:"#667085",marginTop:4}}>Monday–Sunday · Starting from the earliest sold week in this query · {weeklyAverages.length} weeks</div>
   {weeklyAverages.length?(()=>{const W=Math.max(760,weeklyAverages.length*64),H=220,L=42,R=18,T=14,B=42,pw=W-L-R,ph=H-T-B,x=i=>L+(weeklyAverages.length===1?pw/2:i*pw/(weeklyAverages.length-1)),y=v=>T+(100-v)*ph/100,points=weeklyAverages.map((p,i)=>x(i)+","+y(p.average)).join(" ");return <div style={{overflowX:"auto",marginTop:10}}><svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Average pipeline completion by sold week"><line x1={L} y1={T} x2={L} y2={T+ph} stroke="#dce3eb"/>{[0,25,50,75,100].map(v=><g key={v}><line x1={L} y1={y(v)} x2={W-R} y2={y(v)} stroke="#e9edf2" strokeDasharray="3 4"/><text x={L-8} y={y(v)+3} textAnchor="end" fontSize="9" fill="#7b8794">{v}%</text></g>)}<polyline points={points} fill="none" stroke="#245b91" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/>{weeklyAverages.map((p,i)=><g key={p.key}><circle cx={x(i)} cy={y(p.average)} r="4" fill="#245b91" stroke="#fff" strokeWidth="1.5"><title>{p.start.toLocaleDateString("en-GB")} week: {p.average.toFixed(1)}% · {p.count} deals</title></circle>{(weeklyAverages.length<=18||i%Math.ceil(weeklyAverages.length/18)===0||i===weeklyAverages.length-1)&&<text x={x(i)} y={H-22} textAnchor="middle" fontSize="9" fill="#667085">{p.label}</text>}</g>)}</svg></div>})():<div style={{padding:24,textAlign:"center",fontSize:11,color:"#667085"}}>No sold dates available to group into weeks.</div>}
   <div style={{fontSize:10,color:"#7b8794",marginTop:4}}>Each point averages the completion percentage of all deals sold in that Monday–Sunday week. Hover over a point to see the deal count.</div>
  </div>
  <div style={{...panel,padding:12,display:"flex",gap:9,alignItems:"center",flexWrap:"wrap",marginBottom:14}}><div style={{position:"relative",flex:"1 1 260px"}}><Search size={15} style={{position:"absolute",left:10,top:11,color:"#98a2b3"}}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customer, contract, postcode…" style={{height:37,width:"100%",boxSizing:"border-box",border:"1px solid #d8e0e8",borderRadius:8,padding:"0 10px 0 32px",fontSize:12}}/></div><select value={branch} onChange={e=>setBranch(e.target.value)} style={{height:37,minWidth:150,border:"1px solid #d8e0e8",borderRadius:8,padding:"0 10px",background:"#fff",fontSize:12}}><option value="all">All branches</option>{branches.map(b=><option key={b}>{b}</option>)}</select><select value={nextFilter} onChange={e=>setNextFilter(e.target.value)} style={{height:37,minWidth:190,border:"1px solid #d8e0e8",borderRadius:8,padding:"0 10px",background:"#fff",fontSize:12}}><option value="all">All next steps</option>{MILESTONES.map(m=><option key={m.key} value={m.key}>Next: {m.label}</option>)}<option value="complete">Pipeline complete</option></select><span style={{fontSize:11,color:"#667085",marginLeft:"auto"}}>{lastUpdated?"Updated "+lastUpdated.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"}):""}</span></div>

  {error&&<div style={{marginBottom:13,padding:12,borderRadius:8,background:"#fff1f2",border:"1px solid #fecaca",color:"#b42318",fontSize:12}}><AlertCircle size={14} style={{verticalAlign:"middle",marginRight:6}}/>{error}</div>}
  {loading?<div style={{...panel,padding:40,textAlign:"center",color:"#667085"}}>Loading solar jobs…</div>:<div style={{display:"flex",gap:12,alignItems:"flex-start",overflowX:"auto",paddingBottom:12}}>
   {MILESTONES.map((column,index)=>{const jobs=filtered.filter(row=>(nextMilestone(row)?.key||"complete")===column.key);return <div key={column.key} style={{flex:"0 0 280px",minWidth:260,maxWidth:320,background:"#f3f6f9",border:"1px solid #e1e7ee",borderRadius:12,padding:10}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"4px 3px 10px",borderBottom:"1px solid #dce3eb",marginBottom:9}}><div style={{fontSize:12,fontWeight:850,color:"#25364b"}}>{column.label}</div><span style={{minWidth:23,height:23,padding:"0 6px",display:"grid",placeItems:"center",borderRadius:20,background:"#dce7f2",color:"#244766",fontSize:11,fontWeight:850}}>{jobs.length}</span></div>
    <div style={{display:"grid",gap:9}}>{jobs.map(row=>{const done=row.milestones.filter(milestoneComplete).length,pct=Math.round(done/MILESTONES.length*100),next=nextMilestone(row),open=Boolean(expanded[row.id]);return <article key={row.id} style={{...panel,overflow:"hidden"}}>
     <div style={{padding:12}}>
      <div style={{fontSize:13,fontWeight:850,color:"#172b4d"}}>{row.customer_name||"Unnamed customer"}</div>
      <div style={{fontSize:10,color:"#667085",marginTop:4}}>{row.contract_number||"No contract"} · {row.postcode||"No postcode"}</div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",fontSize:9,color:"#667085",marginTop:8}}><span>Sold {dateLabel(row.sale_date)}</span><span>{row.salesperson_name||row.salesperson||"No salesperson"}</span></div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:10,fontSize:10,color:"#667085"}}><span>{done}/{MILESTONES.length} complete</span><strong style={{color:"#173454"}}>{pct}%</strong></div><div style={{height:5,background:"#edf1f5",borderRadius:20,overflow:"hidden",marginTop:4}}><div style={{height:"100%",width:pct+"%",background:"#23834f"}}/></div>
      <div style={{fontSize:10,color:"#475467",marginTop:8}}>Next: <strong>{next?.label||"Pipeline complete"}</strong></div>
      <div style={{fontSize:10,color:"#475467",marginTop:4}}>Balance: <strong>{money(row.balance_outstanding)}</strong></div>
      <div style={{display:"flex",gap:6,marginTop:10}}><button onClick={()=>onSelectDeal?.(row)} style={{flex:1,border:"1px solid #dbe3ec",background:"#fff",borderRadius:7,padding:"7px 5px",fontSize:10,fontWeight:750,color:"#245b91",cursor:"pointer"}}>Open deal <ChevronRight size={11} style={{verticalAlign:"middle"}}/></button><button onClick={()=>setExpanded(v=>({...v,[row.id]:!v[row.id]}))} style={{border:"1px solid #dbe3ec",background:"#f8fafc",borderRadius:7,padding:"7px 8px",fontSize:10,fontWeight:750,color:"#475467",cursor:"pointer"}}>{open?"Hide":"Details"}</button></div>
      {open&&<div style={{marginTop:10,paddingTop:9,borderTop:"1px solid #edf0f4",display:"grid",gap:7}}>{row.milestones.map((m,i)=>{const token=row.id+":"+m.key,canEdit=!m.automatic;return <div key={m.key} style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",gap:6,alignItems:"center"}}><div style={{minWidth:0}}><div style={{fontSize:9,fontWeight:700,color:"#344054"}}>{m.label}</div><div style={{fontSize:9,color:"#98a2b3"}}>{m.date?dateLabel(m.date):m.value||m.source}</div></div>{canEdit?<select disabled={Boolean(saving[token])} value={m.status} onChange={e=>updateMilestone(row,m.key,e.target.value)} style={{maxWidth:104,height:26,border:"1px solid #dce3eb",borderRadius:6,padding:"0 4px",fontSize:9,background:"#fff"}}><option>Not Found</option><option>In Progress</option><option>Complete</option></select>:<Status status={m.status} milestone={m.key}/>}</div>})}
       <div style={{fontSize:10,color:"#667085",paddingTop:4}}>{row.address||"Address not recorded"} · {row.phone||"No phone"}</div>
      </div>}
     </div>
    </article>})}</div>
   </div>})}
   <div style={{flex:"0 0 280px",minWidth:260,background:"#edf7f0",border:"1px solid #cfe7d5",borderRadius:12,padding:10}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"4px 3px 10px",borderBottom:"1px solid #cfe7d5",marginBottom:9}}><div style={{fontSize:12,fontWeight:850,color:"#17623a"}}>Pipeline complete</div><span style={{minWidth:23,height:23,padding:"0 6px",display:"grid",placeItems:"center",borderRadius:20,background:"#d8eee0",color:"#17623a",fontSize:11,fontWeight:850}}>{filtered.filter(row=>!nextMilestone(row)).length}</span></div>
    <div style={{display:"grid",gap:9}}>{filtered.filter(row=>!nextMilestone(row)).map(row=><article key={row.id} style={{...panel,padding:12}}><div style={{fontSize:13,fontWeight:850,color:"#172b4d"}}>{row.customer_name||"Unnamed customer"}</div><div style={{fontSize:10,color:"#667085",marginTop:4}}>{row.contract_number||"No contract"} · {row.postcode||"No postcode"}</div><div style={{fontSize:10,color:"#667085",marginTop:8}}>Sold {dateLabel(row.sale_date)} · 100% complete</div><button onClick={()=>onSelectDeal?.(row)} style={{marginTop:10,width:"100%",border:"1px solid #dbe3ec",background:"#fff",borderRadius:7,padding:"7px 5px",fontSize:10,fontWeight:750,color:"#245b91",cursor:"pointer"}}>Open deal <ChevronRight size={11} style={{verticalAlign:"middle"}}/></button></article>)}</div>
   </div>
  </div>}
  <div style={{marginTop:12,fontSize:10,color:"#778397"}}>Jobs are grouped by their first outstanding milestone. Counts show the number of jobs currently waiting at each next step. Select Details to view and update milestones that are not automatically detected.</div>
 </div></section>
}
