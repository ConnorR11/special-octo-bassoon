import React, { useCallback, useEffect, useMemo, useState } from "react"
import { RefreshCw, Search, Sun, Zap, ClipboardCheck } from "lucide-react"
import { supabase } from "../lib/supabase"

const columns = [
 { key:"epvs",title:"Deals without EPVS application",icon:Sun,tone:"#7c3aed",bg:"#f5f3ff" },
 { key:"dno",title:"Deals without DNO application",icon:Zap,tone:"#1d4ed8",bg:"#eff6ff" },
 { key:"napit",title:"Deals without NAPIT sign off",icon:ClipboardCheck,tone:"#be123c",bg:"#fff1f2" },
]
const dateLabel = value => value ? new Date(value).toLocaleDateString("en-GB") : "—"

export default function SolarComplianceKanban({onSelectDeal}) {
 const [deals,setDeals]=useState([])
 const [epvsLatest,setEpvsLatest]=useState(new Map()),[dnoLatest,setDnoLatest]=useState(new Map()),[napitLatest,setNapitLatest]=useState(new Map())
 const [search,setSearch]=useState(""),[loading,setLoading]=useState(true),[error,setError]=useState(""),[updatedAt,setUpdatedAt]=useState(null)
 const load=useCallback(async()=>{
  setLoading(true);setError("")
  try {
   const allDeals=[];let from=0
   while(true){
    const {data,error}=await supabase.rpc("list_solar_compliance_kanban_deals",{p_offset:from,p_limit:1000})
    if(error)throw error
    allDeals.push(...(data||[]));if(!data||data.length<1000)break;from+=1000
   }
   const ids=allDeals.map(d=>d.id),epvs=new Map(),dno=new Map(),napit=new Map()
   for(let i=0;i<ids.length;i+=500){
    const batch=ids.slice(i,i+500)
    const [er,nr,sr]=await Promise.all([
     supabase.from("epvs_submissions").select("linked_deal_id,status,last_activity_at,epvs_updated_at,epvs_created_at,updated_at").in("linked_deal_id",batch).order("last_activity_at",{ascending:false,nullsFirst:false}).order("epvs_updated_at",{ascending:false,nullsFirst:false}),
     supabase.from("dno_applications").select("deal_id,status,submitted_at,updated_at,created_at").in("deal_id",batch).order("submitted_at",{ascending:false,nullsFirst:false}).order("updated_at",{ascending:false,nullsFirst:false}).order("created_at",{ascending:false}),
     supabase.from("napit_signoffs").select("deal_id,traffic_light,sign_off_date").in("deal_id",batch).not("deal_id","is",null).order("sign_off_date",{ascending:false})
    ])
    if(er.error)throw er.error;if(nr.error)throw nr.error;if(sr.error)throw sr.error
    ;(er.data||[]).forEach(x=>{const id=String(x.linked_deal_id);if(x.linked_deal_id&&!epvs.has(id))epvs.set(id,x)})
    ;(nr.data||[]).forEach(x=>{const id=String(x.deal_id);if(x.deal_id&&!dno.has(id))dno.set(id,x)})
    ;(sr.data||[]).forEach(x=>{const id=String(x.deal_id);if(x.deal_id&&!napit.has(id))napit.set(id,x)})
   }
   setDeals(allDeals);setEpvsLatest(epvs);setDnoLatest(dno);setNapitLatest(napit);setUpdatedAt(new Date())
  }catch(e){setError(e?.message||"Unable to load Solar compliance board.")}finally{setLoading(false)}
 },[])
 useEffect(()=>{load()},[load])
 const grouped=useMemo(()=>{const term=search.trim().toLowerCase(),visible=deals.filter(d=>!term||[d.customer_name,d.contract_number,d.postcode,d.salesperson_name,d.salesperson].some(v=>String(v||"").toLowerCase().includes(term))),result={epvs:[],dno:[],napit:[]};visible.forEach(d=>{const id=String(d.id),latest=napitLatest.get(id);const epvs=epvsLatest.get(id),epvsStatus=String(epvs?.status||"").trim().toLowerCase();if(d.installation_start_date&&(!epvs||!["registered","validated"].includes(epvsStatus)))result.epvs.push(d);const dnoApplication=dnoLatest.get(id);if(!dnoApplication||String(dnoApplication.status||"").trim().toLowerCase()!=="approved")result.dno.push(d);if(d.installation_completion_date&&(!latest||String(latest.traffic_light||"").trim().toLowerCase()==="red"))result.napit.push(d)});result.epvs.sort((a,b)=>new Date(a.installation_start_date)-new Date(b.installation_start_date));result.napit.sort((a,b)=>new Date(a.installation_completion_date)-new Date(b.installation_completion_date));return result},[deals,epvsLatest,dnoLatest,napitLatest,search])
 return <section style={{padding:"24px 26px 40px",background:"#f6f8fb",minHeight:"100%",boxSizing:"border-box",color:"#17212b"}}><div style={{maxWidth:1800,margin:"0 auto"}}>
  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:18}}><div><h1 style={{fontSize:22,margin:"0 0 5px",fontWeight:800}}>Solar Compliance Kanban</h1><div style={{fontSize:12,color:"#667085"}}>Solar deals sold from 1 January 2026 onwards · Deals can appear in multiple columns</div></div><div style={{display:"flex",alignItems:"center",gap:9}}><div style={{position:"relative"}}><Search size={15} style={{position:"absolute",left:11,top:11,color:"#98a2b3"}}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search name, contract, postcode…" style={{height:38,width:260,maxWidth:"65vw",border:"1px solid #d8e0e8",borderRadius:8,padding:"0 10px 0 33px",fontSize:12,boxSizing:"border-box"}}/></div><button onClick={load} disabled={loading} style={{height:38,border:"1px solid #d8e0e8",borderRadius:8,padding:"0 12px",background:"#fff",display:"inline-flex",alignItems:"center",gap:7,fontSize:12,fontWeight:700,cursor:"pointer"}}><RefreshCw size={14}/>Refresh</button></div></div>
  {error&&<div style={{background:"#fef2f2",border:"1px solid #fecaca",borderRadius:8,padding:12,color:"#b91c1c",fontSize:12,marginBottom:14}}>{error}</div>}
  {loading?<div style={{padding:40,textAlign:"center",color:"#667085",background:"#fff",borderRadius:12}}>Loading 2026 onwards Solar deals and compliance records…</div>:<div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(260px,1fr))",gap:14,overflowX:"auto",alignItems:"start"}}>{columns.map(col=>{const Icon=col.icon,items=grouped[col.key];return <div key={col.key} style={{minWidth:260,background:"#eef2f6",border:"1px solid #e1e7ee",borderRadius:12,overflow:"hidden"}}><div style={{padding:"13px 14px",background:col.bg,borderBottom:"1px solid #e1e7ee",display:"flex",alignItems:"center",gap:9}}><Icon size={17} color={col.tone}/><div style={{fontSize:12,fontWeight:800,color:"#344054",flex:1,lineHeight:1.3}}>{col.title}</div><span style={{fontSize:12,fontWeight:850,color:col.tone,background:"#fff",padding:"4px 8px",borderRadius:20}}>{items.length}</span></div><div style={{padding:9,display:"grid",gap:8,maxHeight:"calc(100vh - 245px)",overflowY:"auto"}}>{items.length===0?<div style={{padding:18,textAlign:"center",fontSize:11,color:"#98a2b3"}}>No deals in this stage</div>:items.map(d=><button key={d.id} onClick={()=>onSelectDeal?.(d)} style={{textAlign:"left",background:"#fff",border:"1px solid #e2e8f0",borderRadius:9,padding:"11px 12px",cursor:"pointer",boxShadow:"0 1px 2px rgba(15,23,42,.03)"}}><div style={{fontSize:12,fontWeight:800,color:"#1f2937",marginBottom:5}}>{d.customer_name||"Unnamed customer"}</div><div style={{fontSize:11,color:"#475467",display:"flex",justifyContent:"space-between",gap:8}}><span>{d.contract_number||"No contract"}</span><span>{d.postcode||"—"}</span></div>{col.key==="dno"&&<div style={{marginTop:8}}><span style={{display:"inline-flex",alignItems:"center",padding:"3px 9px",borderRadius:20,fontSize:10,fontWeight:800,background:dnoLatest.get(String(d.id))?"#fef3c7":"#eef2f6",color:dnoLatest.get(String(d.id))?"#92400e":"#475467",border:"1px solid "+(dnoLatest.get(String(d.id))?"#fde68a":"#dbe2ea")}}>{dnoLatest.get(String(d.id))?.status||"No application"}</span></div>}{col.key==="epvs"&&<div style={{marginTop:8}}><span style={{display:"inline-flex",alignItems:"center",padding:"3px 9px",borderRadius:20,fontSize:10,fontWeight:800,background:epvsLatest.get(String(d.id))?"#fef3c7":"#eef2f6",color:epvsLatest.get(String(d.id))?"#92400e":"#475467",border:"1px solid "+(epvsLatest.get(String(d.id))?"#fde68a":"#dbe2ea")}}>{epvsLatest.get(String(d.id))?.status||"No application"}</span></div>}{col.key==="napit"&&<div style={{marginTop:8}}><span style={{display:"inline-flex",alignItems:"center",padding:"3px 9px",borderRadius:20,fontSize:10,fontWeight:800,background:napitLatest.get(String(d.id))?"#fee2e2":"#eef2f6",color:napitLatest.get(String(d.id))?"#b91c1c":"#475467",border:"1px solid "+(napitLatest.get(String(d.id))?"#fecaca":"#dbe2ea")}}>{napitLatest.get(String(d.id))?"Red":"No sign off"}</span></div>}<div style={{fontSize:10,color:"#98a2b3",marginTop:7}}>{col.key==="napit"?"Completion "+dateLabel(d.installation_completion_date):<>Sold {dateLabel(d.sale_date)}{d.installation_start_date?" · Start "+dateLabel(d.installation_start_date):""}</>}</div></button>)}</div></div>})}</div>}
  <div style={{fontSize:10,color:"#98a2b3",marginTop:12}}>{deals.length.toLocaleString("en-GB")} eligible Solar deals · Last refreshed {updatedAt?updatedAt.toLocaleTimeString("en-GB"):"—"}</div>
 </div></section>
}
