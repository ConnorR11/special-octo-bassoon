import React, { useCallback, useEffect, useMemo, useState } from "react"
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell, LineChart, Line } from "recharts"
import { RefreshCw, Search, Boxes, PackageCheck, PoundSterling, Truck, Filter } from "lucide-react"
import { supabase } from "../lib/supabase"
import UnitAnalysis from "./UnitAnalysis"

const PAGE_SIZE = 50
const BATCH_SIZE = 1000
const FIELDS = "UUID,appointment_id,unit_type,contract_number,created_date,location,department,supplier,ordered_date,size_choice,size_value,colour_choice,colour_value,finish_choice,finish_value,style_choice,style_value,glass_choice,glass_value,handle_choice,handle_value,fixed_choice,openers_choice,extras_choice,extras_value,discountable,nondiscountable,net_product_cost,unit_counts,height,width,fitter_unit_count,avg_net_pos"
const COLORS = ["#1677b8","#10a37f","#f59e0b","#7c3aed","#e05d44","#64748b","#db2777","#0891b2"]
const panel = { background:"#fff", border:"1px solid #e3e9ef", borderRadius:12, padding:16, boxShadow:"0 2px 8px rgba(15,23,42,.035)" }
const money = value => Number(value||0).toLocaleString("en-GB",{style:"currency",currency:"GBP",maximumFractionDigits:0})
const count = value => Number(value||0).toLocaleString("en-GB")
const label = value => String(value||"Not recorded").trim() || "Not recorded"
function groupBy(rows,key,valueKey=null) {
  const map=new Map()
  rows.forEach(row=>{const k=label(row[key]);const current=map.get(k)||{name:k,count:0,value:0};current.count++;current.value+=Number(valueKey?row[valueKey]:0)||0;map.set(k,current)})
  return [...map.values()].sort((a,b)=>b.count-a.count)
}
function dateKey(value) { if(!value)return null; const d=new Date(value); return Number.isNaN(d.getTime())?null:`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}` }
function dateLabel(value) { if(!value)return "—"; const d=new Date(value); return Number.isNaN(d.getTime())?"—":d.toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}) }
function Metric({title,value,detail,icon:Icon}) { return <div style={panel}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><span style={{fontSize:11,color:"#718096",fontWeight:650}}>{title}</span><Icon size={17} color="#718096"/></div><div style={{fontSize:25,fontWeight:800,color:"#172b3a",marginTop:8}}>{value}</div><div style={{fontSize:10,color:"#8995a3",marginTop:4}}>{detail}</div></div> }

export default function UnitWork() {
  const [activeTab,setActiveTab]=useState("survey")
  const [rows,setRows]=useState([])
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState("")
  const [search,setSearch]=useState("")
  const [supplier,setSupplier]=useState("all")
  const [department,setDepartment]=useState("all")
  const [unitType,setUnitType]=useState("all")
  const [orderedFilter,setOrderedFilter]=useState("all")
  const [tablePage,setTablePage]=useState(0)
  const [lastUpdated,setLastUpdated]=useState(null)
  const [dealRecords,setDealRecords]=useState([])
  const [missingSurveyCostingRecords,setMissingSurveyCostingRecords]=useState([])
  const [dealContractMap,setDealContractMap]=useState({})
  const [dealsLoading,setDealsLoading]=useState(false)
  const [dealsError,setDealsError]=useState("")
  const [dealSearch,setDealSearch]=useState("")
  const [dealPage,setDealPage]=useState(0)
  const [dealSubTab,setDealSubTab]=useState("update")
  const [exceptionSearch,setExceptionSearch]=useState("")
  const [exceptionPage,setExceptionPage]=useState(0)
  const [contractUpdateLoading,setContractUpdateLoading]=useState(false)
  const [contractUpdateMessage,setContractUpdateMessage]=useState("")
  const [fitterUpdateLoading,setFitterUpdateLoading]=useState(false)
  const [fitterUpdateMessage,setFitterUpdateMessage]=useState("")

  const load=useCallback(async()=>{
    if(!supabase){setError("Supabase is not configured.");setLoading(false);return}
    setLoading(true);setError("")
    try{
      const all=[];let from=0
      while(true){
        const {data,error:queryError}=await supabase.from("units").select(FIELDS).order("created_date",{ascending:false,nullsFirst:false}).range(from,from+BATCH_SIZE-1)
        if(queryError)throw queryError
        const batch=data||[];all.push(...batch)
        if(batch.length<BATCH_SIZE)break
        from+=BATCH_SIZE
      }
      setRows(all);setLastUpdated(new Date())
    }catch(err){setError(err?.message||"Unable to load unit records.");setRows([])}
    finally{setLoading(false)}
  },[])

  useEffect(()=>{load()},[load])

  const suppliers=useMemo(()=>[...new Set(rows.map(r=>label(r.supplier)))].sort(),[rows])
  const departments=useMemo(()=>[...new Set(rows.map(r=>label(r.department)))].sort(),[rows])
  const unitTypes=useMemo(()=>[...new Set(rows.map(r=>label(r.unit_type)))].sort(),[rows])
  const filtered=useMemo(()=>{
    const q=search.trim().toLowerCase()
    return rows.filter(r=>{
      if(label(r.department).toUpperCase()!=="SURVEY")return false
      if(supplier!=="all"&&label(r.supplier)!==supplier)return false
      if(department!=="all"&&label(r.department)!==department)return false
      if(unitType!=="all"&&label(r.unit_type)!==unitType)return false
      if(orderedFilter==="ordered"&&!r.ordered_date&&!r.supplier)return false
      if(orderedFilter==="not-ordered"&&(r.ordered_date||r.supplier))return false
      if(q&&!([r.UUID,r.appointment_id,r.contract_number,r.location,r.unit_type,r.supplier,r.department].some(v=>String(v||"").toLowerCase().includes(q))))return false
      return true
    })
  },[rows,search,supplier,department,unitType,orderedFilter])

  useEffect(()=>{setTablePage(0)},[search,supplier,department,unitType,orderedFilter])

  useEffect(()=>{
    let cancelled=false
    async function loadDeals(){
      if(!supabase||!rows.length)return
      const surveyRows=rows.filter(r=>label(r.department).toUpperCase()==="SURVEY"&&r.appointment_id)
      const orderedUnits=surveyRows.filter(r=>r.ordered_date)
      const ids=[...new Set(surveyRows.map(r=>String(r.appointment_id).trim()).filter(Boolean))]
      if(!ids.length){setDealRecords([]);setDealContractMap({});return}
      setDealsLoading(true);setDealsError("")
      try{
        const deals=[]
        for(let i=0;i<ids.length;i+=100){
          const {data,error}=await supabase.from("deals").select("appointment_row_id,customer_name,net_value,survey_costing,contract_number,product,sale_date,pipedrive_stage,salesperson_name").in("appointment_row_id",ids.slice(i,i+100))
          if(error)throw error
          deals.push(...(data||[]))
        }
        if(cancelled)return
        const byId=new Map()
        deals.forEach(d=>{const id=String(d.appointment_row_id||"").trim();if(id){if(!byId.has(id))byId.set(id,[]);byId.get(id).push(d)}})
        const contractMap={}
        byId.forEach((matches,id)=>{contractMap[id]={count:matches.length,contracts:[...new Set(matches.map(d=>String(d.contract_number||"").trim()).filter(Boolean))],deal:matches.length===1?matches[0]:null,customerNames:[...new Set(matches.map(d=>String(d.customer_name||"").trim()).filter(Boolean))]}})
        setDealContractMap(contractMap)
        const unitStats=new Map()
        orderedUnits.forEach(unit=>{
          const id=String(unit.appointment_id||"").trim()
          if(!id)return
          if(!unitStats.has(id))unitStats.set(id,{unitCount:0,costedCount:0,totalNetCost:0,orderedDate:unit.ordered_date})
          const stats=unitStats.get(id)
          stats.unitCount++
          if(Number(unit.net_product_cost)>0){stats.costedCount++;stats.totalNetCost+=Number(unit.net_product_cost)}
          if(unit.ordered_date&&new Date(unit.ordered_date)>new Date(stats.orderedDate||0))stats.orderedDate=unit.ordered_date
        })
        const grouped=new Map()
        orderedUnits.forEach(unit=>{
          const id=String(unit.appointment_id).trim(),dealMatches=byId.get(id)||[],deal=dealMatches.length===1?dealMatches[0]:null
          if(!deal)return
          if(!grouped.has(id))grouped.set(id,{key:id,customerName:deal.customer_name||unit.location||"Unnamed customer",orderedDate:unit.ordered_date,netValue:Number(deal.net_value)||0,costing:deal.survey_costing,product:deal.product,saleDate:deal.sale_date,stage:deal.pipedrive_stage,salesperson:deal.salesperson_name,totalNetCost:0,unitCount:0,costedCount:0})
          const item=grouped.get(id);item.unitCount++
          if(Number(unit.net_product_cost)>0){item.costedCount++;item.totalNetCost+=Number(unit.net_product_cost)}
          if(new Date(unit.ordered_date)>new Date(item.orderedDate))item.orderedDate=unit.ordered_date
        })
        setDealRecords([...grouped.values()].map(item=>({...item,dealContractNumber:byId.get(item.key)?.[0]?.contract_number||""})).sort((a,b)=>new Date(b.orderedDate)-new Date(a.orderedDate)))
        const missingCostingRows=deals.flatMap(deal=>{
          const id=String(deal.appointment_row_id||"").trim()
          const stats=unitStats.get(id)
          if(String(deal.product||"").trim().toLowerCase()!=="windows"||deal.survey_costing!=null||!stats||stats.unitCount===0||stats.costedCount!==stats.unitCount)return []
          return [{key:`${id}::${deal.contract_number||deal.customer_name||"deal"}`,appointmentId:id,customerName:deal.customer_name||"Unnamed customer",dealContractNumber:deal.contract_number||"",netValue:Number(deal.net_value)||0,saleDate:deal.sale_date,stage:deal.pipedrive_stage,salesperson:deal.salesperson_name,...stats}]
        }).sort((a,b)=>new Date(b.orderedDate)-new Date(a.orderedDate))
        setMissingSurveyCostingRecords(missingCostingRows)
      }catch(err){if(!cancelled){setDealsError(err?.message||"Unable to load deals.");setDealRecords([])}}
      finally{if(!cancelled)setDealsLoading(false)}
    }
    loadDeals()
    return()=>{cancelled=true}
  },[rows])
  const matchingDeals=dealRecords.filter(d=>d.costedCount<d.unitCount).filter(d=>!dealSearch.trim()||[d.customerName,d.key].join(" ").toLowerCase().includes(dealSearch.trim().toLowerCase()))
  const missingSurveyCostingDeals=missingSurveyCostingRecords.filter(d=>!dealSearch.trim()||[d.customerName,d.dealContractNumber,d.key,d.stage].join(" ").toLowerCase().includes(dealSearch.trim().toLowerCase()))
  const DEAL_PAGE_SIZE=10
  const visibleDeals=matchingDeals.slice(dealPage*DEAL_PAGE_SIZE,(dealPage+1)*DEAL_PAGE_SIZE)
  const surveyUnits=rows.filter(r=>label(r.department).toUpperCase()==="SURVEY")
  const exceptionDefinitions={
    contract:{label:"Units with mismatch contract numbers",rows:surveyUnits.map(r=>{
      const unitContract=String(r.contract_number||"").trim()
      const match=dealContractMap[String(r.appointment_id||"").trim()]
      const dealContract=match?.count===1?(match.contracts[0]||""):""
      let issue=""
      if(!match)issue="No related deal"
      else if(!unitContract)issue="Missing unit contract"
      else if(match.contracts.length===0)issue="Related deal contract missing"
      else if(!match.contracts.includes(unitContract))issue="Contract numbers differ"
      return {...r,dealContractNumber:match?.contracts?.join(", ")||"",contractIssue:issue,relatedCustomer:match?.customerNames?.join(", ")||""}
    }).filter(r=>r.contractIssue)},
    ordered:{label:"Units without ordered dates",rows:surveyUnits.filter(r=>!r.ordered_date)},
    fitter:{label:"Units without fitter counts",rows:surveyUnits.filter(r=>r.fitter_unit_count==null||String(r.fitter_unit_count).trim()==="")}
  }
  const activeException=exceptionDefinitions[dealSubTab]
  const fitterCountCandidates=surveyUnits.filter(r=>r.fitter_unit_count==null&&r.UUID&&(["building","scaffolding","roofline","doors"].includes(String(r.unit_type||"").trim().toLowerCase())||(String(r.unit_type||"").trim().toLowerCase()==="french / patio door"&&Number(r.width)>0)||(String(r.unit_type||"").trim().toLowerCase()==="window"&&r.width!=null&&Number.isFinite(Number(r.width))&&Number(r.width)>0)))
  const frenchDoorMissingFitterCount=fitterCountCandidates.length
  const matchingExceptions=(activeException?.rows||[]).filter(r=>!exceptionSearch.trim()||[r.UUID,r.appointment_id,r.contract_number,r.dealContractNumber,r.contractIssue,r.relatedCustomer,r.location,r.unit_type,r.supplier].some(v=>String(v||"").toLowerCase().includes(exceptionSearch.trim().toLowerCase())))
  const EXCEPTION_PAGE_SIZE=10
  const visibleExceptions=matchingExceptions.slice(exceptionPage*EXCEPTION_PAGE_SIZE,(exceptionPage+1)*EXCEPTION_PAGE_SIZE)
  const updateFrenchDoorFitterCounts=async()=>{
    if(fitterUpdateLoading||frenchDoorMissingFitterCount===0)return
    const candidates=fitterCountCandidates
    if(!window.confirm(`Apply fitter counts to ${candidates.length} eligible units with an empty fitter count? Buildings, Scaffolding and Roofline will be set to 0. Standard Doors will be set to 1. French / Patio Doors over 2,000mm will be set to 2 and those under 2,000mm will be set to 1. Windows 3,000mm or wider will be set to 2 and those under 3,000mm will be set to 1. Existing counts will not be changed.`))return
    setFitterUpdateLoading(true);setFitterUpdateMessage("")
    try{
      let updated=0, setToZero=0, setToOne=0, setToTwo=0
      const groups=new Map([[0,[]],[1,[]],[2,[]]])
      candidates.forEach(unit=>{
        const type=String(unit.unit_type||"").trim().toLowerCase()
        const target=["building","scaffolding","roofline"].includes(type)?0:(type==="doors"||(type==="window"&&Number(unit.width)<3000)||(type==="french / patio door"&&Number(unit.width)<2000))?1:2
        groups.get(target).push(unit.UUID)
      })
      for(const [target,ids] of groups){
        for(let i=0;i<ids.length;i+=100){
          const batch=ids.slice(i,i+100)
          const {data,error}=await supabase.from("units").update({fitter_unit_count:target}).in("UUID",batch).is("fitter_unit_count",null).select("UUID")
          if(error)throw error
          const changed=(data||[]).length
          updated+=changed
          if(target===0)setToZero+=changed
          else if(target===1)setToOne+=changed
          else setToTwo+=changed
        }
      }
      setFitterUpdateMessage(`Updated ${count(updated)} units: ${count(setToZero)} buildings set to 0, ${count(setToOne)} units set to 1 and ${count(setToTwo)} units set to 2. Existing fitter counts were left unchanged.`)
      await load()
    }catch(err){setFitterUpdateMessage(err?.message||"Unable to update fitter counts.")}
    finally{setFitterUpdateLoading(false)}
  }
  const updateMissingContractNumbers=async()=>{
    if(contractUpdateLoading)return
    setContractUpdateLoading(true);setContractUpdateMessage("")
    try{
      const missing=surveyUnits.filter(r=>!String(r.contract_number||"").trim()&&String(r.appointment_id||"").trim())
      const appointmentIds=[...new Set(missing.map(r=>String(r.appointment_id).trim()))]
      const dealRows=[]
      for(let i=0;i<appointmentIds.length;i+=100){
        const {data,error}=await supabase.from("deals").select("appointment_row_id,contract_number").in("appointment_row_id",appointmentIds.slice(i,i+100))
        if(error)throw error
        dealRows.push(...(data||[]))
      }
      const groupedDeals=new Map()
      dealRows.forEach(deal=>{
        const id=String(deal.appointment_row_id||"").trim()
        if(!id)return
        if(!groupedDeals.has(id))groupedDeals.set(id,[])
        groupedDeals.get(id).push(String(deal.contract_number||"").trim())
      })
      const byContract=new Map()
      let skipped=0
      appointmentIds.forEach(id=>{
        const matches=groupedDeals.get(id)||[]
        if(matches.length!==1||!matches[0]){skipped++;return}
        const contract=matches[0]
        if(!byContract.has(contract))byContract.set(contract,[])
        byContract.get(contract).push(id)
      })
      let updatedUnits=0
      for(const [contract,ids] of byContract){
        for(let i=0;i<ids.length;i+=100){
          const batch=ids.slice(i,i+100)
          const {error}=await supabase.from("units").update({contract_number:contract}).in("appointment_id",batch).or("contract_number.is.null,contract_number.eq.")
          if(error)throw error
          updatedUnits+=missing.filter(unit=>batch.includes(String(unit.appointment_id||"").trim())).length
        }
      }
      setContractUpdateMessage(`Updated ${count(updatedUnits)} units. ${count(skipped)} appointment IDs were skipped because they had no unique deal match or no deal contract number.`)
      await load()
    }catch(err){setContractUpdateMessage(err?.message||"Unable to update contract numbers.")}
    finally{setContractUpdateLoading(false)}
  }
    const totalCost=filtered.reduce((s,r)=>s+(Number(r.net_product_cost)||0),0)
  const ordered=filtered.filter(r=>r.ordered_date||r.supplier).length
  const avgCost=filtered.length?totalCost/filtered.length:0
  const supplierData=useMemo(()=>groupBy(filtered,"supplier").slice(0,8),[filtered])
  const typeData=useMemo(()=>groupBy(filtered,"unit_type").slice(0,8),[filtered])
  const monthlyData=useMemo(()=>{
    const map=new Map()
    filtered.forEach(r=>{
      const createdMonth=dateKey(r.created_date)
      if(createdMonth){const v=map.get(createdMonth)||{month:createdMonth,created:0,ordered:0};v.created++;map.set(createdMonth,v)}
      const orderedMonth=dateKey(r.ordered_date)
      if(orderedMonth){const v=map.get(orderedMonth)||{month:orderedMonth,created:0,ordered:0};v.ordered++;map.set(orderedMonth,v)}
    })
    return [...map.values()].sort((a,b)=>a.month.localeCompare(b.month)).slice(-18)
  },[filtered])
  const pageRows=filtered.slice(tablePage*PAGE_SIZE,(tablePage+1)*PAGE_SIZE)

  return <section style={{display:"grid",gap:16}}>
    <div style={{display:"flex",gap:8,borderBottom:"1px solid #e3e9ef",paddingBottom:10}}>
      {[["survey","Survey Units"],["deals","Deals to Update"],["analysis","Unit Analysis"]].map(([value,title])=><button key={value} type="button" role="tab" aria-selected={activeTab===value} onClick={()=>setActiveTab(value)} style={{padding:"9px 16px",borderRadius:8,border:activeTab===value?"1px solid #1677b8":"1px solid #dce3ea",background:activeTab===value?"#eaf5fc":"#fff",color:activeTab===value?"#12669d":"#526273",fontWeight:700,fontSize:12,cursor:"pointer"}}>{title}</button>)}
    </div>
    {activeTab==="analysis" ? <UnitAnalysis/> : activeTab==="deals" ? <>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><h2 style={{margin:0,fontSize:20,color:"#172b3a"}}>Deals to Update</h2><p style={{margin:"4px 0 0",fontSize:12,color:"#7b8794"}}>Review deals and survey units with missing information.</p></div></div>
      <div style={{display:"flex",gap:6,flexWrap:"wrap",borderBottom:"1px solid #e3e9ef",paddingBottom:10}}>
        {[["update","Update Deals"],["missing-costing","Missing survey costing"],["contract","Units with mismatch contract numbers"],["ordered","Units without ordered dates"],["fitter","Units without fitter counts"]].map(([key,title])=><button key={key} type="button" onClick={()=>{setDealSubTab(key);setExceptionPage(0);setExceptionSearch("")}} style={{padding:"8px 12px",borderRadius:7,border:dealSubTab===key?"1px solid #1677b8":"1px solid #dce3ea",background:dealSubTab===key?"#eaf5fc":"#fff",color:dealSubTab===key?"#12669d":"#526273",fontSize:11,fontWeight:700,cursor:"pointer"}}>{title}{key==="missing-costing"?` (${count(missingSurveyCostingRecords.length)})`:key!=="update"?` (${count(exceptionDefinitions[key].rows.length)})`:""}</button>)}
      </div>
      {dealSubTab==="update" ? <>
      <div style={{fontSize:11,color:"#8793a0"}}>{dealsLoading?"Loading deals…":`${count(matchingDeals.length)} deals`}</div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><h2 style={{margin:0,fontSize:20,color:"#172b3a"}}>Deals to Update</h2><p style={{margin:"4px 0 0",fontSize:12,color:"#7b8794"}}>Survey deals with ordered units, ready for unit cost updates.</p></div><div style={{fontSize:11,color:"#8793a0"}}>{dealsLoading?"Loading deals…":`${count(matchingDeals.length)} deals`}</div></div>
      <div style={{...panel,padding:0,overflow:"hidden"}}>
        <div style={{padding:15,borderBottom:"1px solid #e8edf2",display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}><h3 style={{margin:0,fontSize:16,color:"#172b3a"}}>Update Deals</h3><div style={{position:"relative",width:290,maxWidth:"100%"}}><Search size={15} style={{position:"absolute",left:11,top:11,color:"#8793a0"}}/><input value={dealSearch} onChange={e=>{setDealSearch(e.target.value);setDealPage(0)}} placeholder="Search customer or appointment…" style={{width:"100%",boxSizing:"border-box",padding:"9px 10px 9px 34px",border:"1px solid #dce3ea",borderRadius:8,fontSize:12}}/></div></div>
        {dealsError&&<div style={{padding:12,color:"#b42318",fontSize:12}}>{dealsError}</div>}
        <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:760}}><thead><tr>{["Ordered date","Customer name","Costing","Net value","Units costed","With net costs"].map(h=><th key={h} style={{padding:"11px 12px",textAlign:"left",fontSize:9,color:"#687782",textTransform:"uppercase",background:"#fafbfc",borderBottom:"1px solid #e8edf2",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead><tbody>
          {dealsLoading&&dealRecords.length===0?<tr><td colSpan={6} style={{padding:28,textAlign:"center",fontSize:12,color:"#8793a0"}}>Loading deals…</td></tr>:visibleDeals.length===0?<tr><td colSpan={6} style={{padding:28,textAlign:"center",fontSize:12,color:"#8793a0"}}>{dealsError?"Deals could not be loaded.":"No deals match this search."}</td></tr>:visibleDeals.map(deal=><tr key={deal.key}><td style={{padding:12,fontSize:11,fontWeight:650,borderBottom:"1px solid #edf1f5",whiteSpace:"nowrap"}}>{dateLabel(deal.orderedDate)}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{deal.customerName}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{deal.costing==null||deal.costing===""?"—":Number.isFinite(Number(deal.costing))?Number(deal.costing).toFixed(2):deal.costing}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5",whiteSpace:"nowrap"}}>{money(deal.netValue)}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{count(deal.unitCount)}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{count(deal.costedCount)}</td></tr>)}
        </tbody></table></div>
        <div style={{padding:12,display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}><span style={{fontSize:11,color:"#718096"}}>Showing {matchingDeals.length?dealPage*DEAL_PAGE_SIZE+1:0}–{Math.min((dealPage+1)*DEAL_PAGE_SIZE,matchingDeals.length)} of {count(matchingDeals.length)}</span><div style={{display:"flex",gap:8}}><button disabled={dealPage===0} onClick={()=>setDealPage(p=>Math.max(0,p-1))} style={{padding:"7px 12px",border:"1px solid #dce3ea",borderRadius:7,background:"#fff",fontSize:11}}>Previous</button><button disabled={(dealPage+1)*DEAL_PAGE_SIZE>=matchingDeals.length} onClick={()=>setDealPage(p=>p+1)} style={{padding:"7px 12px",border:"1px solid #dce3ea",borderRadius:7,background:"#fff",fontSize:11}}>Next</button></div></div>
      </div>
      </> : dealSubTab==="missing-costing" ? <div style={{...panel,padding:0,overflow:"hidden"}}>
        <div style={{padding:15,borderBottom:"1px solid #e8edf2",display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
          <div><h3 style={{margin:0,fontSize:16,color:"#172b3a"}}>Windows deals missing survey costing</h3><p style={{margin:"4px 0 0",fontSize:11,color:"#8793a0"}}>Every ordered survey unit has a positive net product cost. Only deals with no survey costing recorded are shown.</p></div>
          <div style={{position:"relative",width:290,maxWidth:"100%"}}><Search size={15} style={{position:"absolute",left:11,top:11,color:"#8793a0"}}/><input value={dealSearch} onChange={e=>{setDealSearch(e.target.value);setDealPage(0)}} placeholder="Search customer, contract or stage…" style={{width:"100%",boxSizing:"border-box",padding:"9px 10px 9px 34px",border:"1px solid #dce3ea",borderRadius:8,fontSize:12}}/></div>
        </div>
        <div style={{padding:"10px 15px",fontSize:11,color:"#718096"}}>{dealsLoading?"Loading deals…":`${count(missingSurveyCostingDeals.length)} matching Windows deals`}</div>
        {dealsError&&<div style={{padding:12,color:"#b42318",fontSize:12}}>{dealsError}</div>}
        <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:1000}}><thead><tr>{["Latest ordered","Customer","Contract","Sale date","Stage","Salesperson","Survey units","Units with net costs","Total net unit cost"].map(h=><th key={h} style={{padding:"11px 12px",textAlign:"left",fontSize:9,color:"#687782",textTransform:"uppercase",background:"#fafbfc",borderBottom:"1px solid #e8edf2",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead><tbody>
          {dealsLoading&&missingSurveyCostingRecords.length===0&&dealsLoading?<tr><td colSpan={9} style={{padding:28,textAlign:"center",fontSize:12,color:"#8793a0"}}>Loading deals…</td></tr>:missingSurveyCostingDeals.length===0?<tr><td colSpan={9} style={{padding:28,textAlign:"center",fontSize:12,color:"#8793a0"}}>No Windows deals match these conditions.</td></tr>:missingSurveyCostingDeals.slice(dealPage*DEAL_PAGE_SIZE,(dealPage+1)*DEAL_PAGE_SIZE).map(deal=><tr key={deal.key}><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5",whiteSpace:"nowrap"}}>{dateLabel(deal.orderedDate)}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{deal.customerName}</td><td style={{padding:12,fontSize:11,fontWeight:700,borderBottom:"1px solid #edf1f5"}}>{deal.dealContractNumber||"—"}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5",whiteSpace:"nowrap"}}>{dateLabel(deal.saleDate)}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{deal.stage||"—"}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{deal.salesperson||"—"}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{count(deal.unitCount)}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{count(deal.costedCount)}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5",whiteSpace:"nowrap"}}>{money(deal.totalNetCost||0)}</td></tr>)}
        </tbody></table></div>
        <div style={{padding:12,display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}><span style={{fontSize:11,color:"#718096"}}>Showing {missingSurveyCostingDeals.length?dealPage*DEAL_PAGE_SIZE+1:0}–{Math.min((dealPage+1)*DEAL_PAGE_SIZE,missingSurveyCostingDeals.length)} of {count(missingSurveyCostingDeals.length)}</span><div style={{display:"flex",gap:8}}><button disabled={dealPage===0} onClick={()=>setDealPage(p=>Math.max(0,p-1))} style={{padding:"7px 12px",border:"1px solid #dce3ea",borderRadius:7,background:"#fff",fontSize:11}}>Previous</button><button disabled={(dealPage+1)*DEAL_PAGE_SIZE>=missingSurveyCostingDeals.length} onClick={()=>setDealPage(p=>p+1)} style={{padding:"7px 12px",border:"1px solid #dce3ea",borderRadius:7,background:"#fff",fontSize:11}}>Next</button></div></div>
      </div> : <div style={{...panel,padding:0,overflow:"hidden"}}>
        <div style={{padding:15,borderBottom:"1px solid #e8edf2",display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}><div><h3 style={{margin:0,fontSize:16,color:"#172b3a"}}>{activeException?.label}</h3><p style={{margin:"4px 0 0",fontSize:11,color:"#8793a0"}}>{count(matchingExceptions.length)} units requiring review</p></div>{dealSubTab==="fitter"&&<button type="button" onClick={updateFrenchDoorFitterCounts} disabled={fitterUpdateLoading||loading||frenchDoorMissingFitterCount===0} style={{padding:"9px 13px",border:0,borderRadius:8,background:"#1677b8",color:"#fff",fontSize:11,fontWeight:750,cursor:"pointer",opacity:fitterUpdateLoading?0.65:1}}>{fitterUpdateLoading?"Updating…":`Apply fitter counts (${count(frenchDoorMissingFitterCount)})`}</button>}{dealSubTab==="contract"&&<button type="button" onClick={updateMissingContractNumbers} disabled={contractUpdateLoading||loading||matchingExceptions.length===0} style={{padding:"9px 13px",border:0,borderRadius:8,background:"#1677b8",color:"#fff",fontSize:11,fontWeight:750,cursor:"pointer",opacity:contractUpdateLoading?0.65:1}}>{contractUpdateLoading?"Updating…":"Update contract numbers"}</button>}<div style={{position:"relative",width:290,maxWidth:"100%"}}><Search size={15} style={{position:"absolute",left:11,top:11,color:"#8793a0"}}/><input value={exceptionSearch} onChange={e=>{setExceptionSearch(e.target.value);setExceptionPage(0)}} placeholder="Search unit, contract or customer…" style={{width:"100%",boxSizing:"border-box",padding:"9px 10px 9px 34px",border:"1px solid #dce3ea",borderRadius:8,fontSize:12}}/></div></div>
        {dealSubTab==="fitter"&&fitterUpdateMessage&&<div style={{padding:"10px 15px",fontSize:11,color:fitterUpdateMessage.startsWith("Updated")?"#067647":"#b42318",background:fitterUpdateMessage.startsWith("Updated")?"#ecfdf3":"#fff1f0"}}>{fitterUpdateMessage}</div>}{dealSubTab==="contract"&&contractUpdateMessage&&<div style={{padding:"10px 15px",fontSize:11,color:contractUpdateMessage.startsWith("Updated")?"#067647":"#b42318",background:contractUpdateMessage.startsWith("Updated")?"#ecfdf3":"#fff1f0"}}>{contractUpdateMessage}</div>}
        <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:960}}><thead><tr>{["Created date","Customer / location","Unit type","Unit contract number","Related deal contract number","Review reason","Fitter count","Appointment Row ID"].map(h=><th key={h} style={{padding:"11px 12px",textAlign:"left",fontSize:9,color:"#687782",textTransform:"uppercase",background:"#fafbfc",borderBottom:"1px solid #e8edf2",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead><tbody>
          {loading?<tr><td colSpan={8} style={{padding:28,textAlign:"center",fontSize:12,color:"#8793a0"}}>Loading units…</td></tr>:visibleExceptions.length===0?<tr><td colSpan={8} style={{padding:28,textAlign:"center",fontSize:12,color:"#8793a0"}}>No units match this list.</td></tr>:visibleExceptions.map((unit,i)=><tr key={unit.UUID||i}><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5",whiteSpace:"nowrap"}}>{dateLabel(unit.created_date)}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{unit.location||"—"}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{unit.unit_type||"—"}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5",fontWeight:700}}>{unit.contract_number||"—"}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5",fontWeight:700}}>{unit.dealContractNumber||"—"}</td><td style={{padding:12,fontSize:10,borderBottom:"1px solid #edf1f5",color:"#9a6700",fontWeight:650}}>{unit.contractIssue}</td><td style={{padding:12,fontSize:11,borderBottom:"1px solid #edf1f5"}}>{unit.fitter_unit_count??"—"}</td><td style={{padding:12,fontSize:10,borderBottom:"1px solid #edf1f5"}}>{unit.appointment_id||"—"}</td></tr>)}
        </tbody></table></div>
        <div style={{padding:12,display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}><span style={{fontSize:11,color:"#718096"}}>Showing {matchingExceptions.length?exceptionPage*EXCEPTION_PAGE_SIZE+1:0}–{Math.min((exceptionPage+1)*EXCEPTION_PAGE_SIZE,matchingExceptions.length)} of {count(matchingExceptions.length)}</span><div style={{display:"flex",gap:8}}><button disabled={exceptionPage===0} onClick={()=>setExceptionPage(p=>Math.max(0,p-1))} style={{padding:"7px 12px",border:"1px solid #dce3ea",borderRadius:7,background:"#fff",fontSize:11}}>Previous</button><button disabled={(exceptionPage+1)*EXCEPTION_PAGE_SIZE>=matchingExceptions.length} onClick={()=>setExceptionPage(p=>p+1)} style={{padding:"7px 12px",border:"1px solid #dce3ea",borderRadius:7,background:"#fff",fontSize:11}}>Next</button></div></div>
      </div>}
    </> : <>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
      <div><h2 style={{margin:0,fontSize:20,color:"#172b3a"}}>Unit Work</h2><p style={{margin:"4px 0 0",fontSize:12,color:"#7b8794"}}>Analysis of survey units, specifications, suppliers and ordering activity.</p></div>
      <button onClick={load} disabled={loading} style={{display:"inline-flex",alignItems:"center",gap:7,border:"1px solid #d7e0e8",background:"#fff",borderRadius:8,padding:"9px 12px",fontSize:12,cursor:"pointer"}}><RefreshCw size={14}/>{loading?"Loading…":"Refresh data"}</button>
    </div>
    {error&&<div style={{padding:12,borderRadius:8,background:"#fff1f0",color:"#b42318",fontSize:12}}>{error}</div>}
    <div style={{fontSize:11,color:"#8793a0"}}>{loading?"Loading all unit records for analysis…":`${count(rows.length)} unit records loaded${lastUpdated?` · refreshed ${lastUpdated.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"})}`:""}`}</div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(170px,1fr))",gap:12}}>
      <Metric title="Units" value={count(filtered.length)} detail="Matching current filters" icon={Boxes}/>
      <Metric title="Net product cost" value={money(totalCost)} detail="Sum of recorded unit costs" icon={PoundSterling}/>
      <Metric title="Average cost per unit" value={money(avgCost)} detail="Across matching unit records" icon={PoundSterling}/>
      <Metric title="Ordered / supplier recorded" value={count(ordered)} detail={`${filtered.length?Math.round(ordered/filtered.length*100):0}% of matching units`} icon={PackageCheck}/>
      <Metric title="Suppliers" value={count(new Set(filtered.map(r=>label(r.supplier)).filter(x=>x!=="Not recorded")).size)} detail="Distinct recorded suppliers" icon={Truck}/>
    </div>
    <div style={{...panel,display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(170px,1fr))",gap:10,alignItems:"end"}}>
      <label style={{fontSize:11,color:"#64748b"}}>Search units<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="UUID, contract, location…" style={{display:"block",width:"100%",marginTop:5,padding:"9px 10px",border:"1px solid #dce3ea",borderRadius:7,fontSize:12}}/></label>
      {[["Supplier",supplier,setSupplier,suppliers],["Department",department,setDepartment,departments],["Unit type",unitType,setUnitType,unitTypes]].map(([name,value,setter,options])=><label key={name} style={{fontSize:11,color:"#64748b"}}>{name}<select value={value} onChange={e=>setter(e.target.value)} style={{display:"block",width:"100%",marginTop:5,padding:"9px 10px",border:"1px solid #dce3ea",borderRadius:7,background:"#fff",fontSize:12}}><option value="all">All {name.toLowerCase()}s</option>{options.map(v=><option key={v} value={v}>{v}</option>)}</select></label>)}
      <label style={{fontSize:11,color:"#64748b"}}>Ordering status<select value={orderedFilter} onChange={e=>setOrderedFilter(e.target.value)} style={{display:"block",width:"100%",marginTop:5,padding:"9px 10px",border:"1px solid #dce3ea",borderRadius:7,background:"#fff",fontSize:12}}><option value="all">All units</option><option value="ordered">Ordered / supplier recorded</option><option value="not-ordered">No order / supplier recorded</option></select></label>
    </div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(300px,1fr))",gap:14}}>
      <div style={panel}><h3 style={{fontSize:13,margin:"0 0 12px",color:"#253746"}}>Units created vs ordered by month</h3><div style={{height:235}}><ResponsiveContainer width="100%" height="100%"><LineChart data={monthlyData}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="month" tick={{fontSize:9}}/><YAxis tick={{fontSize:9}}/><Tooltip formatter={(value,name)=>[count(value),name==="created"?"Units created":"Units ordered"]}/><Line name="Units created" type="monotone" dataKey="created" stroke="#1677b8" strokeWidth={2} dot={false}/><Line name="Units ordered" type="monotone" dataKey="ordered" stroke="#10a37f" strokeWidth={2} dot={false}/></LineChart></ResponsiveContainer></div><div style={{display:"flex",gap:16,justifyContent:"center",fontSize:10,color:"#64748b"}}><span><b style={{color:"#1677b8"}}>━</b> Units created</span><span><b style={{color:"#10a37f"}}>━</b> Units ordered</span></div></div>
      <div style={panel}><h3 style={{fontSize:13,margin:"0 0 12px",color:"#253746"}}>Top suppliers by unit count</h3><div style={{height:235}}><ResponsiveContainer width="100%" height="100%"><BarChart data={supplierData} layout="vertical" margin={{left:12,right:12}}><CartesianGrid strokeDasharray="3 3" horizontal={false}/><XAxis type="number" tick={{fontSize:9}}/><YAxis type="category" dataKey="name" width={105} tick={{fontSize:9}}/><Tooltip/><Bar dataKey="count" fill="#1677b8" radius={[0,4,4,0]}/></BarChart></ResponsiveContainer></div></div>
      <div style={panel}><h3 style={{fontSize:13,margin:"0 0 8px",color:"#253746"}}>Unit mix by type</h3><div style={{height:175}}><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={typeData} dataKey="count" nameKey="name" outerRadius={76} paddingAngle={1}>{typeData.map((r,i)=><Cell key={r.name} fill={COLORS[i%COLORS.length]}/>)}</Pie><Tooltip formatter={(value,name)=>[`${count(value)} units`,name]}/></PieChart></ResponsiveContainer></div><div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:"7px 12px",marginTop:8}}>{typeData.map((r,i)=><div key={r.name} title={r.name} style={{display:"flex",alignItems:"center",gap:6,minWidth:0,fontSize:10,color:"#526273"}}><span style={{width:8,height:8,borderRadius:2,background:COLORS[i%COLORS.length],flexShrink:0}}/><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",flex:1}}>{r.name}</span><b style={{fontWeight:650,color:"#253746"}}>{Math.round(r.count/Math.max(1,filtered.length)*100)}%</b></div>)}</div></div>
    </div>
    <div style={{...panel,padding:0,overflow:"hidden"}}>
      <div style={{padding:15,borderBottom:"1px solid #e8edf2",display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}><div><h3 style={{margin:0,fontSize:14,color:"#253746"}}>Unit records</h3><p style={{margin:"4px 0 0",fontSize:11,color:"#8793a0"}}>{count(filtered.length)} matching records</p></div><div style={{fontSize:11,color:"#718096"}}>Page {tablePage+1} of {Math.max(1,Math.ceil(filtered.length/PAGE_SIZE))}</div></div>
      <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:1050}}><thead><tr>{["Created","Unit type","Location","Contract","Supplier","Department","Size","Colour","Finish","Net cost","Ordered"].map(h=><th key={h} style={{padding:"10px 11px",textAlign:"left",fontSize:9,color:"#758393",textTransform:"uppercase",letterSpacing:".04em",background:"#f8fafc",borderBottom:"1px solid #e8edf2",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead><tbody>{pageRows.map((r,i)=><tr key={r.UUID||i}>{[dateLabel(r.created_date),label(r.unit_type),label(r.location),label(r.contract_number),label(r.supplier),label(r.department),r.size_value||r.size_choice||"—",r.colour_choice||"—",r.finish_choice||"—",money(r.net_product_cost),dateLabel(r.ordered_date)].map((v,j)=><td key={j} style={{padding:"9px 11px",fontSize:11,color:"#334155",borderBottom:"1px solid #edf1f5",whiteSpace:"nowrap"}}>{v}</td>)}</tr>)}{!pageRows.length&&<tr><td colSpan={11} style={{padding:24,textAlign:"center",color:"#8793a0",fontSize:12}}>No units match these filters.</td></tr>}</tbody></table></div>
      <div style={{padding:12,display:"flex",justifyContent:"space-between",alignItems:"center"}}><button disabled={tablePage===0} onClick={()=>setTablePage(p=>Math.max(0,p-1))} style={{padding:"7px 12px",border:"1px solid #dce3ea",borderRadius:7,background:"#fff",fontSize:11}}>Previous</button><span style={{fontSize:11,color:"#718096"}}>Showing {filtered.length?tablePage*PAGE_SIZE+1:0}–{Math.min((tablePage+1)*PAGE_SIZE,filtered.length)} of {count(filtered.length)}</span><button disabled={(tablePage+1)*PAGE_SIZE>=filtered.length} onClick={()=>setTablePage(p=>p+1)} style={{padding:"7px 12px",border:"1px solid #dce3ea",borderRadius:7,background:"#fff",fontSize:11}}>Next</button></div>
    </div>
    </>}
  </section>
}
