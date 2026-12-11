import React,{useCallback,useEffect,useMemo,useState} from "react"
import {ResponsiveContainer,LineChart,Line,XAxis,YAxis,CartesianGrid,Tooltip} from "recharts"
import {RefreshCw,CalendarDays} from "lucide-react"
import {supabase} from "../lib/supabase"
const SERIES=[{key:"sold",label:"Sold",color:"#16a34a"},{key:"installation",label:"Installation Start",color:"#0ea5e9"},{key:"completion",label:"Installation Complete",color:"#a3a323"},{key:"dno",label:"DNO Submitted",color:"#8b5cf6"},{key:"handover",label:"Handover Pack Sent",color:"#db4b83"},{key:"mpan",label:"Export MPAN Received",color:"#64748b"}]
const parseDate=v=>{if(!v)return null;const d=new Date(String(v).slice(0,10)+"T00:00:00");return Number.isNaN(d.getTime())?null:d}
const startOf=(v,g)=>{const d=new Date(v);if(g==="year")d.setMonth(0,1);else if(g==="quarter")d.setMonth(Math.floor(d.getMonth()/3)*3,1);else if(g==="month")d.setDate(1);else d.setDate(d.getDate()-(d.getDay()+6)%7);d.setHours(0,0,0,0);return d}
const keyOf=d=>d.toISOString().slice(0,10)
const labelOf=(d,g)=>g==="year"?String(d.getFullYear()):g==="quarter"?"Q"+(Math.floor(d.getMonth()/3)+1)+" "+d.getFullYear():g==="month"?d.toLocaleDateString("en-GB",{month:"short",year:"2-digit"}):d.toLocaleDateString("en-GB",{day:"2-digit",month:"short"})
const panel={background:"#fff",border:"1px solid #e1e7ee",borderRadius:12,padding:18}
export default function SolarTimeline(){
 const [deals,setDeals]=useState([]),[dnos,setDnos]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState("")
 const [group,setGroup]=useState("month"),[range,setRange]=useState("ytd"),[from,setFrom]=useState(""),[to,setTo]=useState("")
 const [visible,setVisible]=useState(Object.fromEntries(SERIES.map(s=>[s.key,true])))
 const load=useCallback(async()=>{setLoading(true);setError("");try{
  const all=[];for(let offset=0;;offset+=1000){const {data,error}=await supabase.from("deals").select("id,product,pipedrive_data,status,pipedrive_stage,sale_date,installation_start_date,installation_completion_date,mcs_handover_pack_sent_date").order("sale_date",{ascending:true}).range(offset,offset+999);if(error)throw error;all.push(...(data||[]));if(!data||data.length<1000)break}
  const solar=all.filter(d=>/solar|photovoltaic|\bpv\b/i.test(String(d.product||"")+" "+String(d.pipedrive_data?.product||""))&&!/customer\s+cancelled|\bdecline\b/i.test(String(d.status||"")+" "+String(d.pipedrive_stage||"")+" "+String(d.pipedrive_data?.status||"")+" "+String(d.pipedrive_data?.stage||"")))
  const ids=solar.map(d=>d.id),apps=[];for(let i=0;i<ids.length;i+=150){const {data,error}=await supabase.from("dno_applications").select("deal_id,submitted_at,export_mpan_received_at,export_mpan_confirmed_at,export_mpan,updated_at").in("deal_id",ids.slice(i,i+150)).order("updated_at",{ascending:false});if(error)throw error;apps.push(...(data||[]))}
  const latest=new Map();apps.forEach(a=>{if(!latest.has(String(a.deal_id)))latest.set(String(a.deal_id),a)})
  setDeals(solar);setDnos([...latest.entries()].map(([deal_id,a])=>({deal_id,...a})))
 }catch(e){setError(e?.message||"Unable to load Solar Timeline.");setDeals([]);setDnos([])}finally{setLoading(false)}},[])
 useEffect(()=>{load()},[load])
 const points=useMemo(()=>{const dm=new Map(dnos.map(d=>[String(d.deal_id),d])),events=[]
  deals.forEach(d=>{const n=dm.get(String(d.id));const dates={sold:d.sale_date,installation:d.installation_start_date,completion:d.installation_completion_date,dno:n?.submitted_at,handover:d.mcs_handover_pack_sent_date,mpan:n?.export_mpan_received_at||(n?.export_mpan?n?.export_mpan_confirmed_at:null)}
   Object.entries(dates).forEach(([key,value])=>{const date=parseDate(value);if(date)events.push({key,date})})
  })
  const now=new Date();let a,b;if(range==="ytd"){a=new Date(now.getFullYear(),0,1);b=new Date(now.getFullYear(),11,31)}else if(range==="last12"){a=new Date(now.getFullYear(),now.getMonth()-11,1);b=now}else if(range==="all"){a=events.length?new Date(Math.min(...events.map(e=>e.date.getTime()))):new Date(now.getFullYear(),0,1);b=now}else{a=parseDate(from)||new Date(now.getFullYear(),0,1);b=parseDate(to)||now}
  const buckets=new Map();events.filter(e=>e.date>=a&&e.date<=new Date(b.getFullYear(),b.getMonth(),b.getDate(),23,59,59)).forEach(e=>{const d=startOf(e.date,group),k=keyOf(d);if(!buckets.has(k))buckets.set(k,{date:d,label:labelOf(d,group)});buckets.get(k)[e.key]=(buckets.get(k)[e.key]||0)+1})
  const end=startOf(b,group);for(let d=startOf(a,group);d<=end;){const k=keyOf(d);if(!buckets.has(k))buckets.set(k,{date:new Date(d),label:labelOf(d,group)});if(group==="year")d.setFullYear(d.getFullYear()+1);else if(group==="quarter")d.setMonth(d.getMonth()+3);else if(group==="month")d.setMonth(d.getMonth()+1);else d.setDate(d.getDate()+7)}
  return [...buckets.values()].sort((x,y)=>x.date-y.date).map(x=>{const y={...x};SERIES.forEach(s=>{if(y[s.key]===undefined)y[s.key]=0});return y})
 },[deals,dnos,group,range,from,to])
 const totals=useMemo(()=>Object.fromEntries(SERIES.map(s=>[s.key,points.reduce((n,p)=>n+p[s.key],0)])),[points])
 const input={border:"1px solid #d0d5dd",borderRadius:8,padding:"9px 11px",background:"#fff",fontSize:12,color:"#344054"}
 return <section style={{padding:"4px 0 28px",color:"#263445"}}>
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20,flexWrap:"wrap",gap:12}}><div><h1 style={{margin:0,fontSize:25,color:"#263c62"}}>Solar Timeline</h1><p style={{margin:"5px 0 0",fontSize:13,color:"#7b8794"}}>Solar job milestones over time</p></div><button onClick={load} style={{...input,display:"flex",gap:7,alignItems:"center"}}><RefreshCw size={14}/> Refresh</button></div>
  <div style={{...panel,display:"flex",gap:12,alignItems:"end",flexWrap:"wrap",marginBottom:16}}>
   <label style={{display:"grid",gap:6,fontSize:11,color:"#667085"}}>Group by<select value={group} onChange={e=>setGroup(e.target.value)} style={input}><option value="week">Week</option><option value="month">Month</option><option value="quarter">Quarter</option><option value="year">Year</option></select></label>
   <label style={{display:"grid",gap:6,fontSize:11,color:"#667085"}}>Date range<select value={range} onChange={e=>setRange(e.target.value)} style={input}><option value="ytd">Year to date</option><option value="last12">Last 12 months</option><option value="all">All time</option><option value="custom">Custom range</option></select></label>
   {range==="custom"&&<><label style={{display:"grid",gap:6,fontSize:11,color:"#667085"}}>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)} style={input}/></label><label style={{display:"grid",gap:6,fontSize:11,color:"#667085"}}>To<input type="date" value={to} onChange={e=>setTo(e.target.value)} style={input}/></label></>}
  </div>
  {error&&<div role="alert" style={{...panel,color:"#b42318",marginBottom:14}}>{error}</div>}
  <div style={panel}><div style={{display:"flex",gap:8,alignItems:"center",fontSize:18,fontWeight:700,marginBottom:16,color:"#1f2937"}}><CalendarDays size={19}/> Solar Timeline | Based on milestone dates</div>
   {loading?<div style={{height:380,display:"grid",placeItems:"center",color:"#667085"}}>Loading timeline...</div>:<ResponsiveContainer width="100%" height={390}><LineChart data={points} margin={{top:12,right:16,left:0,bottom:12}}><CartesianGrid strokeDasharray="3 3" stroke="#e7eaee"/><XAxis dataKey="label" tick={{fontSize:11,fill:"#667085"}} minTickGap={20}/><YAxis allowDecimals={false} tick={{fontSize:11,fill:"#667085"}}/><Tooltip contentStyle={{borderRadius:9,border:"1px solid #e1e7ee",fontSize:12}}/>{SERIES.filter(s=>visible[s.key]).map(s=><Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={{r:3}} activeDot={{r:5}}/>)}</LineChart></ResponsiveContainer>}
   <div style={{display:"flex",justifyContent:"center",gap:"10px 18px",flexWrap:"wrap",padding:"8px 0 4px"}}>{SERIES.map(s=><button key={s.key} type="button" onClick={()=>setVisible(v=>({...v,[s.key]:!v[s.key]}))} aria-pressed={visible[s.key]} style={{display:"inline-flex",alignItems:"center",gap:7,border:0,background:"transparent",color:visible[s.key]?"#667085":"#aeb5bf",fontSize:12,cursor:"pointer",textDecoration:visible[s.key]?"none":"line-through"}}><span style={{width:10,height:10,borderRadius:3,background:visible[s.key]?s.color:"#cbd5e1"}}/>{s.label}</button>)}</div>
  </div>
  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10,marginTop:14}}>{SERIES.map(s=><div key={s.key} style={{...panel,padding:14,opacity:visible[s.key]?1:.55}}><div style={{fontSize:11,color:"#667085",marginBottom:6}}>{s.label}</div><div style={{fontSize:24,fontWeight:750,color:"#263c62"}}>{totals[s.key]||0}</div><div style={{fontSize:10,color:"#98a2b3"}}>Milestones in selected period</div></div>)}</div>
 </section>
}