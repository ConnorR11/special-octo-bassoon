import React, { useCallback, useEffect, useMemo, useState } from "react"
import { RefreshCw, Search, Sun, FileText, Zap, ClipboardCheck } from "lucide-react"
import { supabase } from "../lib/supabase"
import SurveyProgressBar from "../components/SurveyProgressBar"

const columns = [
 { key:"survey",title:"Deals missing solar survey",icon:FileText,tone:"#b45309",bg:"#fffbeb" },
 { key:"epvs",title:"Deals without EPVS application",icon:Sun,tone:"#7c3aed",bg:"#f5f3ff" },
 { key:"dno",title:"Deals without DNO application",icon:Zap,tone:"#1d4ed8",bg:"#eff6ff" },
 { key:"napit",title:"Deals without NAPIT sign off",icon:ClipboardCheck,tone:"#be123c",bg:"#fff1f2" },
]
const dateLabel = value => value ? new Date(value).toLocaleDateString("en-GB") : "—"

export default function SolarComplianceKanban({onSelectDeal}) {
 const [deals,setDeals]=useState([]),[documents,setDocuments]=useState([]),[surveyAnswers,setSurveyAnswers]=useState(new Map())
 const [epvsIds,setEpvsIds]=useState(new Set()),[dnoIds,setDnoIds]=useState(new Set()),[napitIds,setNapitIds]=useState(new Set())
 const [search,setSearch]=useState(""),[loading,setLoading]=useState(true),[error,setError]=useState(""),[updatedAt,setUpdatedAt]=useState(null)
 const load=useCallback(async()=>{
  setLoading(true);setError("")
  try {
   const allDeals=[];let from=0
   while(true){
    const {data,error}=await supabase.from("deals")
     .select("id,contract_number,customer_name,postcode,sale_date,installation_start_date,salesperson_name,salesperson,product,pipedrive_stage,balance_outstanding")
     .ilike("product","%solar%").gte("sale_date","2026-01-01")
     .not("contract_number","is",null)
     .order("sale_date",{ascending:false}).range(from,from+999)
    if(error)throw error
    allDeals.push(...(data||[]));if(!data||data.length<1000)break;from+=1000
   }
   const eligibleDeals=allDeals.filter(d=>/^S\\d+$/i.test(String(d.contract_number||""))&&Number(String(d.contract_number).slice(1))>=12345&&!["customer cancelled","decline"].includes(String(d.pipedrive_stage||"").trim().toLowerCase())&&d.balance_outstanding!==0)
   const ids=eligibleDeals.map(d=>d.id),docs=[],answersMap=new Map(),epvs=new Set(),dno=new Set(),napit=new Set()
   for(let i=0;i<ids.length;i+=500){
    const batch=ids.slice(i,i+500)
    const [dr,ar,er,nr,sr]=await Promise.all([
     supabase.from("deal_documents").select("deal_id,category,survey_section").in("deal_id",batch),
     supabase.from("deal_survey_answers").select("deal_id,answers").in("deal_id",batch),
     supabase.from("epvs_submissions").select("linked_deal_id").in("linked_deal_id",batch),
     supabase.from("dno_applications").select("deal_id").in("deal_id",batch),
     supabase.from("napit_signoffs").select("deal_id").in("deal_id",batch).not("deal_id","is",null)
    ])
    if(dr.error)throw dr.error;if(ar.error)throw ar.error;if(er.error)throw er.error;if(nr.error)throw nr.error;if(sr.error)throw sr.error
    docs.push(...(dr.data||[]));(ar.data||[]).forEach(x=>answersMap.set(String(x.deal_id),x.answers||{}))
    ;(er.data||[]).forEach(x=>{if(x.linked_deal_id)epvs.add(String(x.linked_deal_id))})
    ;(nr.data||[]).forEach(x=>{if(x.deal_id)dno.add(String(x.deal_id))})
    ;(sr.data||[]).forEach(x=>{if(x.deal_id)napit.add(String(x.deal_id))})
   }
   setDeals(eligibleDeals);setDocuments(docs);setSurveyAnswers(answersMap);setEpvsIds(epvs);setDnoIds(dno);setNapitIds(napit);setUpdatedAt(new Date())
  }catch(e){setError(e?.message||"Unable to load Solar compliance board.")}finally{setLoading(false)}
 },[])
 useEffect(()=>{load()},[load])
 const grouped=useMemo(()=>{const term=search.trim().toLowerCase(),visible=deals.filter(d=>!term||[d.customer_name,d.contract_number,d.postcode,d.salesperson_name,d.salesperson].some(v=>String(v||"").toLowerCase().includes(term))),docsByDeal=new Map();documents.forEach(doc=>{const id=String(doc.deal_id);if(!docsByDeal.has(id))docsByDeal.set(id,[]);docsByDeal.get(id).push(doc)});const photoSections=["Front of Property","Rear of Property","Side of Property","Close Up of Consumer Unit","Close Up of Electricity Meter","Close Up of Cut Out","Wide Of Consumer Unit","Loft Access Point","Loft Roof Truss","Internal DC Route","External DC Route","Proposed Inverter Location","Proposed Battery Location","Proposed Canopy Location","Proposed Panel Layout","Alternative Roof Elevations","Existing Solar Equipment","Existing EV Charger","High Electrical Usage Items","Shading Issues"];const result={survey:[],epvs:[],dno:[],napit:[]};visible.forEach(d=>{const id=String(d.id),docs=docsByDeal.get(id)||[],answers=surveyAnswers.get(id)||{},answeredCount=Object.values(answers).filter(v=>String(v||"").trim()).length,photoSectionsComplete=new Set(docs.filter(x=>x.category==="survey_photos").map(x=>x.survey_section||"Front of Property")),photoCount=docs.filter(x=>x.category==="survey_photos").length;d.surveyProgress=[docs.some(x=>x.category==="survey_video")?"complete":"outstanding",docs.some(x=>x.category==="electricity_bill_epvs_waiver")?"complete":"outstanding",answeredCount>=27?"complete":answeredCount>0?"in-progress":"outstanding",photoSections.every(section=>photoSectionsComplete.has(section))?"complete":photoCount>0?"in-progress":"outstanding"];const cats=new Set(docs.map(x=>x.category));if(!(cats.has("survey_video")&&cats.has("electricity_bill_epvs_waiver")&&cats.has("survey_pdf")))result.survey.push(d);if(!epvsIds.has(id))result.epvs.push(d);if(!dnoIds.has(id))result.dno.push(d);if(!napitIds.has(id))result.napit.push(d)});return result},[deals,documents,surveyAnswers,epvsIds,dnoIds,napitIds,search])
 return <section style={{padding:"24px 26px 40px",background:"#f6f8fb",minHeight:"100%",boxSizing:"border-box",color:"#17212b"}}><div style={{maxWidth:1800,margin:"0 auto"}}>
  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:18}}><div><h1 style={{fontSize:22,margin:"0 0 5px",fontWeight:800}}>Solar Compliance Kanban</h1><div style={{fontSize:12,color:"#667085"}}>Solar deals sold from 1 January 2026 onwards · Deals can appear in multiple columns</div></div><div style={{display:"flex",alignItems:"center",gap:9}}><div style={{position:"relative"}}><Search size={15} style={{position:"absolute",left:11,top:11,color:"#98a2b3"}}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search name, contract, postcode…" style={{height:38,width:260,maxWidth:"65vw",border:"1px solid #d8e0e8",borderRadius:8,padding:"0 10px 0 33px",fontSize:12,boxSizing:"border-box"}}/></div><button onClick={load} disabled={loading} style={{height:38,border:"1px solid #d8e0e8",borderRadius:8,padding:"0 12px",background:"#fff",display:"inline-flex",alignItems:"center",gap:7,fontSize:12,fontWeight:700,cursor:"pointer"}}><RefreshCw size={14}/>Refresh</button></div></div>
  {error&&<div style={{background:"#fef2f2",border:"1px solid #fecaca",borderRadius:8,padding:12,color:"#b91c1c",fontSize:12,marginBottom:14}}>{error}</div>}
  {loading?<div style={{padding:40,textAlign:"center",color:"#667085",background:"#fff",borderRadius:12}}>Loading 2026 onwards Solar deals and compliance records…</div>:<div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(260px,1fr))",gap:14,overflowX:"auto",alignItems:"start"}}>{columns.map(col=>{const Icon=col.icon,items=grouped[col.key];return <div key={col.key} style={{minWidth:260,background:"#eef2f6",border:"1px solid #e1e7ee",borderRadius:12,overflow:"hidden"}}><div style={{padding:"13px 14px",background:col.bg,borderBottom:"1px solid #e1e7ee",display:"flex",alignItems:"center",gap:9}}><Icon size={17} color={col.tone}/><div style={{fontSize:12,fontWeight:800,color:"#344054",flex:1,lineHeight:1.3}}>{col.title}</div><span style={{fontSize:12,fontWeight:850,color:col.tone,background:"#fff",padding:"4px 8px",borderRadius:20}}>{items.length}</span></div><div style={{padding:9,display:"grid",gap:8,maxHeight:"calc(100vh - 245px)",overflowY:"auto"}}>{items.length===0?<div style={{padding:18,textAlign:"center",fontSize:11,color:"#98a2b3"}}>No deals in this stage</div>:items.map(d=><button key={d.id} onClick={()=>onSelectDeal?.(d)} style={{textAlign:"left",background:"#fff",border:"1px solid #e2e8f0",borderRadius:9,padding:"11px 12px",cursor:"pointer",boxShadow:"0 1px 2px rgba(15,23,42,.03)"}}><div style={{fontSize:12,fontWeight:800,color:"#1f2937",marginBottom:5}}>{d.customer_name||"Unnamed customer"}</div><div style={{fontSize:11,color:"#475467",display:"flex",justifyContent:"space-between",gap:8}}><span>{d.contract_number||"No contract"}</span><span>{d.postcode||"—"}</span></div><div style={{marginTop:9}}><SurveyProgressBar progress={d.surveyProgress} compact /></div><div style={{fontSize:10,color:"#98a2b3",marginTop:7}}>Sold {dateLabel(d.sale_date)}{d.installation_start_date?" · Start "+dateLabel(d.installation_start_date):""}</div></button>)}</div></div>})}</div>}
  <div style={{fontSize:10,color:"#98a2b3",marginTop:12}}>{deals.length.toLocaleString("en-GB")} eligible Solar deals · Last refreshed {updatedAt?updatedAt.toLocaleTimeString("en-GB"):"—"}</div>
 </div></section>
}
