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
 const [unmatched,setUnmatched]=useState([])
 const [chartSignoffs,setChartSignoffs]=useState([])
 const [matching,setMatching]=useState(null)
 const [dealSearch,setDealSearch]=useState("")
 const [matchSaving,setMatchSaving]=useState(false)
 const [matchError,setMatchError]=useState("")
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState("")
 const [tab,setTab]=useState("without")
 const [search,setSearch]=useState("")
 const [editing,setEditing]=useState(null)
 const [form,setForm]=useState({contract_number:"",signed_off_by:"",note:"",traffic_light:"",sign_off_date:localDateTime()})
 const [saving,setSaving]=useState(false)
 const [formError,setFormError]=useState("")
 const load=useCallback(async()=>{
  setLoading(true);setError("")
  try {
   const deals=[];let from=0
   while(true){const {data,error}=await supabase.from("deals").select("id,contract_number,customer_name,postcode,sale_date,installation_start_date,product,salesperson_name,salesperson,pipedrive_stage").ilike("product","%solar%").order("installation_start_date",{ascending:true,nullsFirst:false}).range(from,from+999);if(error)throw error;deals.push(...(data||[]));if(!data||data.length<1000)break;from+=1000}
   const ids=deals.map(d=>d.id)
   const signoffs=[];for(let i=0;i<ids.length;i+=500){const {data,error}=await supabase.from("napit_signoffs").select("id,deal_id,contract_number,signed_off_by,note,traffic_light,sign_off_date,created_at,updated_at").in("deal_id",ids.slice(i,i+500)).order("sign_off_date",{ascending:false,nullsFirst:false}).order("created_at",{ascending:false,nullsFirst:false});if(error)throw error;signoffs.push(...(data||[]))}
   const {data:unmatchedRows,error:unmatchedError}=await supabase.from("napit_signoffs").select("id,deal_id,contract_number,signed_off_by,note,traffic_light,sign_off_date,created_at").is("deal_id",null).order("sign_off_date",{ascending:false})
   if(unmatchedError)throw unmatchedError
   const allChartRows=[];let chartFrom=0
   while(true){const {data,error}=await supabase.from("napit_signoffs").select("traffic_light,sign_off_date").not("sign_off_date","is",null).order("sign_off_date",{ascending:true}).range(chartFrom,chartFrom+999);if(error)throw error;allChartRows.push(...(data||[]));if(!data||data.length<1000)break;chartFrom+=1000}
   const byDeal=new Map();signoffs.forEach(s=>{const key=String(s.deal_id);if(!byDeal.has(key))byDeal.set(key,[]);byDeal.get(key).push(s)})
   setRows(deals.map(d=>{const history=byDeal.get(String(d.id))||[];return {...d,signoffs:history,signoff:history[0]||null}}))
   setUnmatched(unmatchedRows||[])
   setChartSignoffs(allChartRows)
  } catch(e){setError(e?.message||"Unable to load NAPIT sign-offs.");setRows([]);setUnmatched([]);setChartSignoffs([])}
  finally{setLoading(false)}
 },[])
 useEffect(()=>{load()},[load])
 const isSoldIn2026=r=>{const value=r.sale_date;if(!value)return false;const date=new Date(value);return !Number.isNaN(date.getTime())&&date>=new Date("2026-01-01T00:00:00")}
 const counts=useMemo(()=>({
  without:rows.filter(r=>!r.signoff&&isSoldIn2026(r)&&!["customer cancelled","decline"].includes(String(r.pipedrive_stage||"").trim().toLowerCase())).length,
  incomplete:rows.filter(r=>r.signoff&&["red",""].includes(String(r.signoff.traffic_light||"").toLowerCase())).length,
  complete:rows.filter(r=>r.signoff&&["green","amber"].includes(String(r.signoff.traffic_light||"").toLowerCase())).length,
  unmatched:unmatched.length
 }),[rows,unmatched])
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
  if(tab==="without")return !r.signoff&&isSoldIn2026(r)&&!["customer cancelled","decline"].includes(String(r.pipedrive_stage||"").trim().toLowerCase())
  if(tab==="incomplete")return Boolean(r.signoff)&&["red",""].includes(String(r.signoff.traffic_light||"").toLowerCase())
  return Boolean(r.signoff)&&["green","amber"].includes(String(r.signoff.traffic_light||"").toLowerCase())
 }),[rows,tab,search])
 const filteredUnmatched=useMemo(()=>unmatched.filter(s=>{const q=search.trim().toLowerCase();return !q||[s.contract_number,s.signed_off_by,s.note].some(v=>String(v||"").toLowerCase().includes(q))}),[unmatched,search])
 const availableDeals=useMemo(()=>rows.filter(d=>{const q=dealSearch.trim().toLowerCase();return !q||[d.customer_name,d.contract_number,d.postcode,d.salesperson_name,d.salesperson].some(v=>String(v||"").toLowerCase().includes(q))}),[rows,dealSearch])
 const fmt=v=>v?new Date(v).toLocaleString("en-GB",{dateStyle:"short",timeStyle:"short"}):"—"
 const openSignoff=(r,e,createNew=false)=>{e?.stopPropagation();const selected=createNew?null:r.signoff;setEditing({...r,signoff:selected});setForm({contract_number:selected?.contract_number||r.contract_number||"",signed_off_by:selected?.signed_off_by||"",note:selected?.note||"",traffic_light:selected?.traffic_light||"",sign_off_date:toDateTimeInput(selected?.sign_off_date)});setFormError("")}
 const linkUnmatched=async(deal)=>{if(!matching||!deal)return;setMatchSaving(true);setMatchError("");try{const {error}=await supabase.from("napit_signoffs").update({deal_id:deal.id,updated_at:new Date().toISOString()}).eq("id",matching.id).is("deal_id",null);if(error)throw error;setMatching(null);setDealSearch("");await load()}catch(e){setMatchError(e?.message||"Unable to link this note.")}finally{setMatchSaving(false)}}
 const saveSignoff=async()=>{if(!editing)return;setSaving(true);setFormError("");try{const payload={deal_id:editing.id,contract_number:form.contract_number.trim()||null,signed_off_by:form.signed_off_by.trim()||null,note:form.note.trim(),traffic_light:form.traffic_light||null,sign_off_date:form.sign_off_date?new Date(form.sign_off_date).toISOString():null,updated_at:new Date().toISOString()};const result=editing.signoff?await supabase.from("napit_signoffs").update(payload).eq("id",editing.signoff.id):await supabase.from("napit_signoffs").insert(payload);if(result.error)throw result.error;setEditing(null);await load()}catch(e){setFormError(e?.message||"Unable to save sign-off.")}finally{setSaving(false)}}
 const pill=(value)=>{const key=String(value||"").toLowerCase();const colors={green:["#dcfce7","#16803c"],amber:["#ffedd5","#c56a12"],red:["#fee2e2","#dc2626"]};const [bg,color]=colors[key]||["#f2f4f7","#667085"];return <span style={{background:bg,color,borderRadius:20,padding:"4px 9px",fontSize:10,fontWeight:750}}>{value||"Not set"}</span>}
 return <section style={{display:"grid",gap:14}}>
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
   <div><h1 style={{margin:0,fontSize:22,fontWeight:800,color:"#172b4d"}}>NAPIT Sign Off</h1><p style={{margin:"5px 0 0",fontSize:12,color:"#667085"}}>Technical sign-off records for solar installations</p></div>
   <button onClick={load} disabled={loading} style={{display:"inline-flex",alignItems:"center",gap:7,padding:"9px 12px",border:"1px solid #d0d5dd",borderRadius:8,background:"#fff",fontWeight:700,color:"#344054",cursor:"pointer"}}><RefreshCw size={15}/>{loading?"Refreshing…":"Refresh"}</button>
  </div>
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
  <div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(0,1fr))",gap:10}}>
   {tabs.map(t=><button key={t.key} onClick={()=>{setSearch("");setTab(t.key)}} style={{...panel,padding:"13px 14px",textAlign:"left",cursor:"pointer",border:tab===t.key?"2px solid "+t.tone:"1px solid #e1e7ee",display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
    <span style={{fontSize:12,fontWeight:750,color:tab===t.key?"#172b4d":"#475467"}}>{t.label}</span><span style={{background:t.bg,color:t.tone,borderRadius:20,padding:"5px 11px",fontSize:13,fontWeight:850,minWidth:34,textAlign:"center"}}>{counts[t.key]}</span>
   </button>)}
   <button onClick={()=>{setSearch("");setTab("unmatched")}} style={{...panel,padding:"13px 14px",textAlign:"left",cursor:"pointer",border:tab==="unmatched"?"2px solid #475467":"1px solid #e1e7ee",display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}><span style={{fontSize:12,fontWeight:750,color:tab==="unmatched"?"#172b4d":"#475467"}}>Unmatched Notes</span><span style={{background:"#e4e7ec",color:"#344054",borderRadius:20,padding:"5px 11px",fontSize:13,fontWeight:850,minWidth:34,textAlign:"center"}}>{counts.unmatched}</span></button>
  </div>
  <div key={tab} style={{...panel,overflow:"hidden"}}>
   <div style={{padding:13,borderBottom:"1px solid #e8edf2",display:"flex",justifyContent:"space-between",gap:10,alignItems:"center",flexWrap:"wrap"}}>
    <strong style={{fontSize:13,color:"#344054"}}>{tab==="unmatched"?"Unmatched Notes":tabs.find(t=>t.key===tab)?.label} ({tab==="unmatched"?filteredUnmatched.length:filtered.length})</strong>
    <div style={{position:"relative",minWidth:230}}><Search size={15} style={{position:"absolute",left:10,top:10,color:"#98a2b3"}}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customer, contract or postcode" style={{width:"100%",boxSizing:"border-box",padding:"8px 10px 8px 32px",border:"1px solid #d0d5dd",borderRadius:8,fontSize:12}}/></div>
   </div>
   {error&&<div style={{padding:12,color:"#b42318",fontSize:12}}>{error}</div>}
   {loading?<div style={{padding:30,textAlign:"center",color:"#667085"}}>Loading sign-off records…</div>:tab==="unmatched"?(filteredUnmatched.length===0?<div style={{padding:30,textAlign:"center",color:"#667085"}}>No unmatched notes.</div>:<div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:760}}><thead><tr>{["Contract number","Signed off by","Sign-off date","Technical note","Traffic light","Action"].map(x=><th key={x} style={th}>{x}</th>)}</tr></thead><tbody>{filteredUnmatched.map(s=><tr key={s.id}><td style={td}><strong>{s.contract_number||"No contract number"}</strong></td><td style={td}>{s.signed_off_by||"—"}</td><td style={td}>{fmt(s.sign_off_date)}</td><td style={{...td,maxWidth:420,whiteSpace:"normal"}}>{s.note||"—"}</td><td style={td}>{pill(s.traffic_light)}</td><td style={td}><button onClick={()=>{setMatching(s);setDealSearch("");setMatchError("")}} style={{padding:"6px 10px",border:"1px solid #bfd3ee",borderRadius:7,background:"#eff6ff",color:"#174ea6",fontSize:11,fontWeight:750,cursor:"pointer"}}>Match to deal</button></td></tr>)}</tbody></table></div>):filtered.length===0?<div style={{padding:30,textAlign:"center",color:"#667085"}}>No deals in this tab.</div>:
   <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:760}}>
    <thead><tr>{["Customer / Contract","Postcode","Installation start","Salesperson","Signed Off By","Technical note","Traffic light","Sign Off Date","Action"].map(x=><th key={x} style={th}>{x}</th>)}</tr></thead>
    <tbody>{filtered.map(r=><tr key={r.id} onClick={()=>onSelectDeal?.(r)} style={{cursor:"pointer"}}>
     <td style={td}><strong>{r.customer_name||"Unnamed customer"}</strong><div style={{fontSize:10,color:"#667085",marginTop:3}}>{r.signoff?.contract_number||r.contract_number||"No contract number"}</div></td>
     <td style={td}>{r.postcode||"—"}</td><td style={td}>{fmt(r.installation_start_date)}</td><td style={td}>{r.salesperson_name||r.salesperson||"—"}</td><td style={td}>{r.signoff?.signed_off_by||"—"}</td>
     <td style={{...td,maxWidth:360,whiteSpace:"normal"}}>{r.signoff?.note||"—"}</td><td style={td}>{pill(r.signoff?.traffic_light)}</td><td style={td}>{fmt(r.signoff?.sign_off_date)}</td><td style={td}><div style={{display:"flex",gap:5,flexWrap:"wrap"}}>{r.signoff&&<button onClick={e=>openSignoff(r,e)} style={{padding:"6px 9px",border:"1px solid #bfd3ee",borderRadius:7,background:"#eff6ff",color:"#174ea6",fontSize:11,fontWeight:750,cursor:"pointer"}}>Edit latest</button>}<button onClick={e=>openSignoff(r,e,true)} style={{display:"inline-flex",alignItems:"center",gap:5,padding:"6px 9px",border:"1px solid #bfd3ee",borderRadius:7,background:"#eff6ff",color:"#174ea6",fontSize:11,fontWeight:750,cursor:"pointer"}}><Plus size={13}/>New sign off</button></div></td>
    </tr>)}</tbody>
   </table></div>}
  </div>
  <div style={{fontSize:10,color:"#98a2b3",display:"flex",alignItems:"center",gap:6}}><ClipboardCheck size={13}/> Select a deal to open its CRM record.</div>
  {matching&&<div onClick={()=>!matchSaving&&setMatching(null)} style={{position:"fixed",inset:0,zIndex:1001,background:"rgba(15,23,42,.48)",display:"flex",alignItems:"center",justifyContent:"center",padding:16}}><div onClick={e=>e.stopPropagation()} style={{background:"#fff",borderRadius:14,padding:20,width:"min(650px,100%)",maxHeight:"85vh",overflow:"auto",boxShadow:"0 20px 60px rgba(0,0,0,.22)"}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}><h2 style={{margin:0,fontSize:18,color:"#172b4d"}}>Match unmatched note</h2><button onClick={()=>setMatching(null)} disabled={matchSaving} style={{border:0,background:"transparent",cursor:"pointer"}}><X size={19}/></button></div><div style={{fontSize:12,color:"#667085",marginBottom:12}}>Contract: <strong>{matching.contract_number||"Not supplied"}</strong> · Signed off by: {matching.signed_off_by||"—"} · {fmt(matching.sign_off_date)}</div><div style={{padding:12,background:"#f8fafc",borderRadius:8,fontSize:12,whiteSpace:"pre-wrap",marginBottom:14}}>{matching.note||"No technical note"}</div><label style={{display:"block",fontSize:12,fontWeight:700,color:"#344054",marginBottom:6}}>Find the correct deal</label><input value={dealSearch} onChange={e=>setDealSearch(e.target.value)} placeholder="Search customer, contract number or postcode" style={{width:"100%",boxSizing:"border-box",padding:10,border:"1px solid #d0d5dd",borderRadius:8,marginBottom:10}}/><div style={{maxHeight:300,overflowY:"auto",border:"1px solid #e1e7ee",borderRadius:8}}>{availableDeals.length===0?<div style={{padding:15,fontSize:12,color:"#667085"}}>No available deals found. Deals with existing sign-offs are included; this note will be added as another sign-off.</div>:availableDeals.slice(0,100).map(d=><div key={d.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,padding:10,borderBottom:"1px solid #edf1f5"}}><div style={{minWidth:0}}><strong style={{fontSize:12}}>{d.customer_name||"Unnamed customer"}</strong><div style={{fontSize:11,color:"#667085",marginTop:3}}>{d.contract_number||"No contract"} · {d.postcode||"No postcode"} · {d.salesperson_name||d.salesperson||"No salesperson"}</div></div><button onClick={()=>linkUnmatched(d)} disabled={matchSaving} style={{flexShrink:0,padding:"7px 10px",border:0,borderRadius:7,background:"#174ea6",color:"#fff",fontSize:11,fontWeight:750,cursor:"pointer"}}>{matchSaving?"Linking…":"Select deal"}</button></div>)}</div>{availableDeals.length>100&&<div style={{fontSize:10,color:"#667085",marginTop:6}}>Showing first 100 results. Refine your search to find the deal.</div>}{matchError&&<div style={{color:"#b42318",fontSize:12,marginTop:10}}>{matchError}</div>}<div style={{display:"flex",justifyContent:"flex-end",marginTop:14}}><button onClick={()=>setMatching(null)} disabled={matchSaving} style={{padding:"8px 12px",border:"1px solid #d0d5dd",borderRadius:8,background:"#fff"}}>Cancel</button></div></div></div>}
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
