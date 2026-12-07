import React, { useCallback, useEffect, useMemo, useState } from "react"
import { RefreshCw, Search, ClipboardCheck, Plus, X } from "lucide-react"
import { supabase } from "../lib/supabase"

const panel={background:"#fff",border:"1px solid #e1e7ee",borderRadius:12,boxShadow:"0 2px 8px rgba(15,23,42,.04)"}
const th={padding:"11px 13px",textAlign:"left",color:"#64748b",fontSize:10,textTransform:"uppercase",letterSpacing:".04em",borderBottom:"1px solid #e8edf2",whiteSpace:"nowrap"}
const td={padding:"10px 12px",borderBottom:"1px solid #edf1f5",fontSize:12}
const localDateTime=()=>{const d=new Date();d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,16)}
const toDateTimeInput=v=>{if(!v)return localDateTime();const d=new Date(v);if(Number.isNaN(d.getTime()))return localDateTime();d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,16)}
const tabs=[
 {key:"without",label:"Deals without Sign Off",tone:"#dc2626",bg:"#fee2e2"},
 {key:"incomplete",label:"Deal with Incomplete Sign Off",tone:"#c56a12",bg:"#ffedd5"},
 {key:"complete",label:"Deal with Sign Off",tone:"#16803c",bg:"#dcfce7"}
]
export default function NAPITSignOff({onSelectDeal}) {
 const [rows,setRows]=useState([])
 const [chartSignoffs,setChartSignoffs]=useState([])
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState("")
 const [tab,setTab]=useState("without")
 const [search,setSearch]=useState("")
 const [editing,setEditing]=useState(null)
 const [form,setForm]=useState({contract_number:"",signed_off_by:"",note:"",traffic_light:"",sign_off_date:localDateTime()})
 const [saving,setSaving]=useState(false)
 const [formError,setFormError]=useState("")
 const [stageActionLoading,setStageActionLoading]=useState(false)
 const [stagePreview,setStagePreview]=useState(null)
 const [stageActionError,setStageActionError]=useState("")
 const load=useCallback(async()=>{
  setLoading(true);setError("")
  try {
   const deals=[];let from=0
   while(true){const {data,error}=await supabase.from("deals").select("id,contract_number,customer_name,postcode,sale_date,installation_start_date,installation_completion_date,installation_electrics_team,installation_roof_team,product,salesperson_name,salesperson,pipedrive_stage").ilike("product","%solar%").order("installation_start_date",{ascending:true,nullsFirst:false}).range(from,from+999);if(error)throw error;deals.push(...(data||[]));if(!data||data.length<1000)break;from+=1000}
   const ids=deals.map(d=>d.id)
   const signoffs=[];for(let i=0;i<ids.length;i+=500){const {data,error}=await supabase.from("napit_signoffs").select("id,deal_id,contract_number,signed_off_by,note,traffic_light,sign_off_date,created_at,updated_at").in("deal_id",ids.slice(i,i+500)).order("sign_off_date",{ascending:false,nullsFirst:false}).order("created_at",{ascending:false,nullsFirst:false});if(error)throw error;signoffs.push(...(data||[]))}
   const allChartRows=[];let chartFrom=0
   while(true){const {data,error}=await supabase.from("napit_signoffs").select("traffic_light,sign_off_date").not("sign_off_date","is",null).order("sign_off_date",{ascending:true}).range(chartFrom,chartFrom+999);if(error)throw error;allChartRows.push(...(data||[]));if(!data||data.length<1000)break;chartFrom+=1000}
   const byDeal=new Map();signoffs.forEach(s=>{const key=String(s.deal_id);if(!byDeal.has(key))byDeal.set(key,[]);byDeal.get(key).push(s)})
   setRows(deals.map(d=>{const history=byDeal.get(String(d.id))||[];return {...d,signoffs:history,signoff:history[0]||null}}))
   setChartSignoffs(allChartRows)
  } catch(e){setError(e?.message||"Unable to load NAPIT sign-offs.");setRows([]);setChartSignoffs([])}
  finally{setLoading(false)}
 },[])
 useEffect(()=>{load()},[load])
 const isSoldIn2026=r=>{const value=r.sale_date;if(!value)return false;const date=new Date(value);return !Number.isNaN(date.getTime())&&date>=new Date("2026-01-01T00:00:00")}
 const isInstallationStartInPast=r=>{if(!r.installation_start_date)return false;const start=new Date(r.installation_start_date);if(Number.isNaN(start.getTime()))return false;const today=new Date();today.setHours(0,0,0,0);start.setHours(0,0,0,0);return start<today}
 const counts=useMemo(()=>({
  without:rows.filter(r=>!r.signoff&&isSoldIn2026(r)&&isInstallationStartInPast(r)&&!["customer cancelled","decline"].includes(String(r.pipedrive_stage||"").trim().toLowerCase())).length,
  incomplete:rows.filter(r=>r.signoff&&["red",""].includes(String(r.signoff.traffic_light||"").toLowerCase())).length,
  complete:rows.filter(r=>r.signoff&&["green","amber"].includes(String(r.signoff.traffic_light||"").toLowerCase())).length,
 }),[rows])
 const monthlyTraffic=useMemo(()=>{
  const months=new Map()
  chartSignoffs.forEach(s=>{
   const light=String(s.traffic_light||"").toLowerCase()
   if(!["green","amber","red"].includes(light)||!s.sign_off_date)return
   const d=new Date(s.sign_off_date);if(Number.isNaN(d.getTime()))return
   const key=String(d.getFullYear())+"-"+String(d.getMonth()+1).padStart(2,"0")
   if(!months.has(key))months.set(key,{green:0,amber:0,red:0})
   months.get(key)[light]++
  })
  return [...months.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([key,c])=>{
   const total=c.green+c.amber+c.red;const date=new Date(Number(key.slice(0,4)),Number(key.slice(5,7))-1,1)
   return {key,label:date.toLocaleDateString("en-GB",{month:"short",year:"2-digit"}),...c,total,greenPct:c.green/total*100,amberPct:c.amber/total*100,redPct:c.red/total*100}
  })
 },[chartSignoffs])
 const filtered=useMemo(()=>rows.filter(r=>{
  const q=search.trim().toLowerCase()
  const match=!q||[r.customer_name,r.contract_number,r.postcode,r.salesperson_name,r.salesperson].some(v=>String(v||"").toLowerCase().includes(q))
  if(!match)return false
  if(tab==="without")return !r.signoff&&isSoldIn2026(r)&&isInstallationStartInPast(r)&&!["customer cancelled","decline"].includes(String(r.pipedrive_stage||"").trim().toLowerCase())
  if(tab==="incomplete")return Boolean(r.signoff)&&["red",""].includes(String(r.signoff.traffic_light||"").toLowerCase())
  return Boolean(r.signoff)&&["green","amber"].includes(String(r.signoff.traffic_light||"").toLowerCase())
 }),[rows,tab,search])
 const fmt=v=>v?new Date(v).toLocaleString("en-GB",{dateStyle:"short",timeStyle:"short"}):"—"
 const fmtDate=v=>v?new Date(v).toLocaleDateString("en-GB"):"—"
 const openSignoff=(r,e,createNew=false)=>{e?.stopPropagation();const selected=createNew?null:r.signoff;setEditing({...r,signoff:selected});setForm({contract_number:selected?.contract_number||r.contract_number||"",signed_off_by:selected?.signed_off_by||"",note:selected?.note||"",traffic_light:selected?.traffic_light||"",sign_off_date:toDateTimeInput(selected?.sign_off_date)});setFormError("")}
 const requestNapitStageUpdate=async(action)=>{
  setStageActionLoading(true);setStageActionError("")
  try{
   const {data:sessionData,error:sessionError}=await supabase.auth.getSession()
   if(sessionError)throw sessionError
   const token=sessionData?.session?.access_token
   if(!token)throw new Error("Your session has expired. Please sign in again.")
   const response=await fetch("/api/admin/napit-stage-complete",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({action})})
   const result=await response.json().catch(()=>({}))
   if(!response.ok||!result.success)throw new Error(result.error||"Unable to process the Pipedrive stage update.")
   if(action==="preview")setStagePreview(result)
   else{setStagePreview(null);await load();window.alert("Pipedrive stage update complete. Updated: "+result.updated+" · Skipped: "+result.skipped+" · Failed: "+result.failed)}
  }catch(e){setStageActionError(e?.message||"Unable to process the Pipedrive stage update.")}
  finally{setStageActionLoading(false)}
 }
 const saveSignoff=async()=>{if(!editing)return;setSaving(true);setFormError("");try{const payload={deal_id:editing.id,contract_number:form.contract_number.trim()||null,signed_off_by:form.signed_off_by.trim()||null,note:form.note.trim(),traffic_light:form.traffic_light||null,sign_off_date:form.sign_off_date?new Date(form.sign_off_date).toISOString():null,updated_at:new Date().toISOString()};const result=editing.signoff?await supabase.from("napit_signoffs").update(payload).eq("id",editing.signoff.id):await supabase.from("napit_signoffs").insert(payload);if(result.error)throw result.error;setEditing(null);await load()}catch(e){setFormError(e?.message||"Unable to save sign-off.")}finally{setSaving(false)}}
 const pill=(value)=>{const key=String(value||"").toLowerCase();const colors={green:["#dcfce7","#16803c"],amber:["#ffedd5","#c56a12"],red:["#fee2e2","#dc2626"]};const [bg,color]=colors[key]||["#f2f4f7","#667085"];return <span style={{background:bg,color,borderRadius:20,padding:"4px 9px",fontSize:10,fontWeight:750}}>{value||"Not set"}</span>}
 return <section style={{display:"grid",gap:14}}>
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
   <div><h1 style={{margin:0,fontSize:22,fontWeight:800,color:"#172b4d"}}>NAPIT Sign Off</h1><p style={{margin:"5px 0 0",fontSize:12,color:"#667085"}}>Technical sign-off records for solar installations</p></div>
   <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><button onClick={()=>{setStagePreview(null);setStageActionError("");requestNapitStageUpdate("preview")}} disabled={loading||stageActionLoading} style={{display:"inline-flex",alignItems:"center",gap:7,padding:"9px 12px",border:"1px solid #bfd3ee",borderRadius:8,background:"#eff6ff",fontWeight:750,color:"#174ea6",cursor:"pointer"}}>{stageActionLoading?"Checking…":"Move Green/Amber sign-offs to complete"}</button><button onClick={load} disabled={loading||stageActionLoading} style={{display:"inline-flex",alignItems:"center",gap:7,padding:"9px 12px",border:"1px solid #d0d5dd",borderRadius:8,background:"#fff",fontWeight:700,color:"#344054",cursor:"pointer"}}><RefreshCw size={15}/>{loading?"Refreshing…":"Refresh"}</button></div>
  </div>
  {(stageActionError||stagePreview)&&<div style={{...panel,padding:14,borderColor:stageActionError?"#fecdca":"#b2ddff",background:stageActionError?"#fff7f6":"#f5faff"}}>
   {stageActionError?<div style={{fontSize:12,color:"#b42318",fontWeight:650}}>{stageActionError}</div>:<><div style={{fontSize:13,fontWeight:800,color:"#174ea6"}}>Pipedrive stage update preview</div><div style={{fontSize:12,color:"#475467",marginTop:5}}>Found {stagePreview.found} CRM deals whose most recent NAPIT sign-off is Green or Amber and whose CRM stage is NAPIT Sign Off. {stagePreview.ready} are still in that stage in Pipedrive and ready to move to NAPIT Sign Off Complete. {stagePreview.skipped} have changed stage in Pipedrive and will be skipped.</div><div style={{display:"flex",gap:8,marginTop:12,flexWrap:"wrap"}}><button onClick={()=>requestNapitStageUpdate("run")} disabled={stageActionLoading||stagePreview.ready===0} style={{padding:"8px 12px",border:0,borderRadius:8,background:"#175cd3",color:"#fff",fontSize:12,fontWeight:750,cursor:"pointer"}}>{stageActionLoading?"Updating…":"Confirm and move "+stagePreview.ready+" deals"}</button><button onClick={()=>setStagePreview(null)} disabled={stageActionLoading} style={{padding:"8px 12px",border:"1px solid #d0d5dd",borderRadius:8,background:"#fff",color:"#344054",fontSize:12,fontWeight:700,cursor:"pointer"}}>Cancel</button></div></>}
  </div>}
  <div style={{...panel,padding:"15px 16px 12px"}}>
   <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap",marginBottom:12}}>
    <strong style={{fontSize:13,color:"#344054"}}>Monthly traffic light breakdown</strong>
    <div style={{display:"flex",gap:12,flexWrap:"wrap",fontSize:10,color:"#667085"}}>
     {[["#16a34a","Green"],["#f59e0b","Amber"],["#dc2626","Red"]].map(([color,label])=><span key={label} style={{display:"inline-flex",alignItems:"center",gap:5}}><i style={{width:8,height:8,borderRadius:2,background:color}}/>{label}</span>)}
    </div>
   </div>
   {monthlyTraffic.length===0?<div style={{padding:"24px 8px",textAlign:"center",fontSize:12,color:"#667085"}}>No traffic light results with a sign-off date yet.</div>:<div style={{overflowX:"auto"}}>
    <div style={{display:"flex",alignItems:"flex-end",gap:12,minWidth:Math.max(520,monthlyTraffic.length*54),height:208,padding:"0 4px"}}>
     {monthlyTraffic.map(m=><div key={m.key} style={{height:"100%",flex:"1 0 34px",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"flex-end",gap:5}}>
      <div title={m.label+": "+m.green+" Green, "+m.amber+" Amber, "+m.red+" Red"} style={{height:174,width:"100%",maxWidth:42,display:"flex",flexDirection:"column",justifyContent:"flex-end",borderRadius:"5px 5px 0 0",overflow:"hidden",background:"#f2f4f7"}}>
       {m.redPct>0&&<div style={{height:m.redPct+"%",minHeight:2,background:"#dc2626",display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",fontSize:9,fontWeight:800,overflow:"hidden"}}>{m.redPct>=9?Math.round(m.redPct)+"%":""}</div>}
       {m.amberPct>0&&<div style={{height:m.amberPct+"%",minHeight:2,background:"#f59e0b",display:"flex",alignItems:"center",justifyContent:"center",color:"#422006",fontSize:9,fontWeight:800,overflow:"hidden"}}>{m.amberPct>=9?Math.round(m.amberPct)+"%":""}</div>}
       {m.greenPct>0&&<div style={{height:m.greenPct+"%",minHeight:2,background:"#16a34a",display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",fontSize:9,fontWeight:800,overflow:"hidden"}}>{m.greenPct>=9?Math.round(m.greenPct)+"%":""}</div>}
      </div>
      <span style={{fontSize:9,color:"#667085",whiteSpace:"nowrap"}}>{m.label}</span><span style={{fontSize:9,color:"#98a2b3"}}>{m.total}</span>
     </div>)}
    </div>
   </div>}
   <div style={{fontSize:10,color:"#98a2b3",marginTop:7}}>Labels show each colour's percentage of Green, Amber and Red results for that month. Records with no traffic light set are excluded.</div>
  </div>
  <div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:10}}>
   {tabs.map(t=><button key={t.key} onClick={()=>{setSearch("");setTab(t.key)}} style={{...panel,padding:"13px 14px",textAlign:"left",cursor:"pointer",border:tab===t.key?"2px solid "+t.tone:"1px solid #e1e7ee",display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
    <span style={{fontSize:12,fontWeight:750,color:tab===t.key?"#172b4d":"#475467"}}>{t.label}</span><span style={{background:t.bg,color:t.tone,borderRadius:20,padding:"5px 11px",fontSize:13,fontWeight:850,minWidth:34,textAlign:"center"}}>{counts[t.key]}</span>
   </button>)}
  </div>
  <div key={tab} style={{...panel,overflow:"hidden"}}>
   <div style={{padding:13,borderBottom:"1px solid #e8edf2",display:"flex",justifyContent:"space-between",gap:10,alignItems:"center",flexWrap:"wrap"}}>
    <strong style={{fontSize:13,color:"#344054"}}>{tabs.find(t=>t.key===tab)?.label} ({filtered.length})</strong>
    <div style={{position:"relative",minWidth:230}}><Search size={15} style={{position:"absolute",left:10,top:10,color:"#98a2b3"}}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customer, contract or postcode" style={{width:"100%",boxSizing:"border-box",padding:"8px 10px 8px 32px",border:"1px solid #d0d5dd",borderRadius:8,fontSize:12}}/></div>
   </div>
   {error&&<div style={{padding:12,color:"#b42318",fontSize:12}}>{error}</div>}
   {loading?<div style={{padding:30,textAlign:"center",color:"#667085"}}>Loading sign-off records…</div>:filtered.length===0?<div style={{padding:30,textAlign:"center",color:"#667085"}}>No deals in this tab.</div>:
   <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:tab==="without"?760:1200}}>
    {tab==="without"?<>
     <thead><tr>{["Name","Contract number","Postcode","Start date","Completion date","Electrical team","Roofing team","Action"].map(x=><th key={x} style={th}>{x}</th>)}</tr></thead>
     <tbody>{filtered.map(r=><tr key={r.id} onClick={()=>onSelectDeal?.(r)} style={{cursor:"pointer"}}>
      <td style={td}><strong>{r.customer_name||"Unnamed customer"}</strong></td>
      <td style={td}>{r.contract_number||"—"}</td>
      <td style={td}>{r.postcode||"—"}</td><td style={td}>{fmtDate(r.installation_start_date)}</td><td style={td}>{fmtDate(r.installation_completion_date)}</td><td style={td}>{r.installation_electrics_team||"—"}</td><td style={td}>{r.installation_roof_team||"—"}</td>
      <td style={td}><button onClick={e=>openSignoff(r,e,true)} style={{display:"inline-flex",alignItems:"center",gap:5,padding:"6px 9px",border:"1px solid #bfd3ee",borderRadius:7,background:"#eff6ff",color:"#174ea6",fontSize:11,fontWeight:750,cursor:"pointer"}}><Plus size={13}/>New sign off</button></td>
     </tr>)}</tbody>
    </>:<>
     <thead><tr>{["Customer / Contract","Postcode","Installation start","Salesperson","Signed Off By","Technical note","Traffic light","Sign Off Date","Action"].map(x=><th key={x} style={th}>{x}</th>)}</tr></thead>
     <tbody>{filtered.map(r=><tr key={r.id} onClick={()=>onSelectDeal?.(r)} style={{cursor:"pointer"}}>
      <td style={td}><strong>{r.customer_name||"Unnamed customer"}</strong><div style={{fontSize:10,color:"#667085",marginTop:3}}>{r.signoff?.contract_number||r.contract_number||"No contract number"}</div></td>
      <td style={td}>{r.postcode||"—"}</td><td style={td}>{fmt(r.installation_start_date)}</td><td style={td}>{r.salesperson_name||r.salesperson||"—"}</td><td style={td}>{r.signoff?.signed_off_by||"—"}</td>
      <td style={{...td,maxWidth:360,whiteSpace:"normal"}}>{r.signoff?.note||"—"}</td><td style={td}>{pill(r.signoff?.traffic_light)}</td><td style={td}>{fmt(r.signoff?.sign_off_date)}</td>
      <td style={td}><div style={{display:"flex",gap:5,flexWrap:"wrap"}}>{r.signoff&&!(tab==="incomplete"&&String(r.signoff.traffic_light||"").trim())&&<button onClick={e=>openSignoff(r,e)} style={{padding:"6px 9px",border:"1px solid #bfd3ee",borderRadius:7,background:"#eff6ff",color:"#174ea6",fontSize:11,fontWeight:750,cursor:"pointer"}}>Edit latest</button>}<button onClick={e=>openSignoff(r,e,true)} style={{display:"inline-flex",alignItems:"center",gap:5,padding:"6px 9px",border:"1px solid #bfd3ee",borderRadius:7,background:"#eff6ff",color:"#174ea6",fontSize:11,fontWeight:750,cursor:"pointer"}}><Plus size={13}/>New sign off</button></div></td>
     </tr>)}</tbody>
    </>}
   </table></div>}
  </div>
  <div style={{fontSize:10,color:"#98a2b3",display:"flex",alignItems:"center",gap:6}}><ClipboardCheck size={13}/> Select a deal to open its CRM record.</div>
  {editing&&<div onClick={()=>!saving&&setEditing(null)} style={{position:"fixed",inset:0,zIndex:1000,background:"rgba(15,23,42,.48)",display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
   <div onClick={e=>e.stopPropagation()} style={{background:"#fff",borderRadius:14,padding:20,width:"min(520px,100%)",boxShadow:"0 20px 60px rgba(0,0,0,.22)"}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:5}}><h2 style={{margin:0,fontSize:18,color:"#172b4d"}}>{editing.signoff?"Complete NAPIT sign off":"Create NAPIT sign off"}</h2><button onClick={()=>setEditing(null)} disabled={saving} style={{border:0,background:"transparent",cursor:"pointer",color:"#667085"}}><X size={19}/></button></div>
    <div style={{fontSize:12,color:"#667085",marginBottom:16}}>{editing.customer_name||"Unnamed customer"} · {editing.contract_number||"No contract number"}</div>
    <label style={{display:"block",fontSize:12,fontWeight:700,color:"#344054",marginBottom:6}}>Contract number</label>
    <input value={form.contract_number} onChange={e=>setForm(v=>({...v,contract_number:e.target.value}))} placeholder="Enter contract number" style={{width:"100%",boxSizing:"border-box",padding:10,border:"1px solid #d0d5dd",borderRadius:8,marginBottom:14}}/>
    <label style={{display:"block",fontSize:12,fontWeight:700,color:"#344054",marginBottom:6}}>Person who completed sign off</label>
    <input value={form.signed_off_by} onChange={e=>setForm(v=>({...v,signed_off_by:e.target.value}))} placeholder="Enter full name" style={{width:"100%",boxSizing:"border-box",padding:10,border:"1px solid #d0d5dd",borderRadius:8,marginBottom:14}}/>
    <label style={{display:"block",fontSize:12,fontWeight:700,color:"#344054",marginBottom:6}}>Sign Off Date</label>
    <input type="datetime-local" value={form.sign_off_date} onChange={e=>setForm(v=>({...v,sign_off_date:e.target.value}))} style={{width:"100%",boxSizing:"border-box",padding:10,border:"1px solid #d0d5dd",borderRadius:8,marginBottom:14}}/>
    <label style={{display:"block",fontSize:12,fontWeight:700,color:"#344054",marginBottom:6}}>Technical note</label>
    <textarea value={form.note} onChange={e=>setForm(v=>({...v,note:e.target.value}))} rows={5} placeholder="Enter technical sign-off notes…" style={{width:"100%",boxSizing:"border-box",padding:10,border:"1px solid #d0d5dd",borderRadius:8,resize:"vertical",marginBottom:14,fontFamily:"inherit"}}/>
    <label style={{display:"block",fontSize:12,fontWeight:700,color:"#344054",marginBottom:6}}>Traffic light</label>
    <select value={form.traffic_light} onChange={e=>setForm(v=>({...v,traffic_light:e.target.value}))} style={{width:"100%",padding:10,border:"1px solid #d0d5dd",borderRadius:8,background:"#fff",marginBottom:14}}><option value="">Not set yet</option><option value="Green">Green</option><option value="Amber">Amber</option><option value="Red">Red</option></select>
    {formError&&<div style={{color:"#b42318",fontSize:12,marginBottom:12}}>{formError}</div>}
    <div style={{display:"flex",justifyContent:"flex-end",gap:8}}><button onClick={()=>setEditing(null)} disabled={saving} style={{padding:"9px 13px",border:"1px solid #d0d5dd",borderRadius:8,background:"#fff",cursor:"pointer"}}>Cancel</button><button onClick={saveSignoff} disabled={saving||!form.note.trim()||!form.sign_off_date} style={{padding:"9px 14px",border:0,borderRadius:8,background:"#174ea6",color:"#fff",fontWeight:750,cursor:"pointer",opacity:(saving||!form.note.trim()||!form.sign_off_date)?0.6:1}}>{saving?"Saving…":"Save sign off"}</button></div>
   </div>
  </div>}
 </section>
}
