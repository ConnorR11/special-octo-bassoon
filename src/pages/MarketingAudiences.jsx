import React, { useEffect, useMemo, useState } from "react"
import { supabase } from "../lib/supabase"
import { Users, Send, MessageSquare, ArrowLeft, RefreshCw, Search } from "lucide-react"
import SMSInbox from "./SMSInbox"
import DigitalPageHeader from "../components/DigitalPageHeader"

const PAGE_SIZE = 50
const isValidUkMobile = value => {
  const digits = String(value || "").replace(/[^0-9]/g, "")
  const national = digits.startsWith("0044") ? "0" + digits.slice(4) : digits.startsWith("44") ? "0" + digits.slice(2) : digits
  return /^07\d{9}$/.test(national)
}
const normalisePhone = value => {
  const digits = String(value || "").replace(/\\D/g, "")
  if (digits.startsWith("0044")) return "0" + digits.slice(4)
  if (digits.startsWith("44")) return "0" + digits.slice(2)
  return digits
}
const receivedTime = lead => lead.received_date_time ? new Date(lead.received_date_time).getTime() : 0
const dateLabel = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString("en-GB") : "—"

function AudienceTab() {
  const [audiences,setAudiences]=useState([])
  const [loading,setLoading]=useState(true)
  const [refreshing,setRefreshing]=useState(false)
  const [error,setError]=useState("")
  const [selectedAudience,setSelectedAudience]=useState(null)
  const [audienceLeads,setAudienceLeads]=useState([])
  const [leadsLoading,setLeadsLoading]=useState(false)
  const [leadError,setLeadError]=useState("")
  const [page,setPage]=useState(0)
  const [search,setSearch]=useState("")

  async function loadAudiences() {
    setLoading(true); setError("")
    const {data,error}=await supabase.from("marketing_audiences").select("*").order("updated_at",{ascending:false})
    if(error)setError(error.message); else setAudiences(data||[])
    setLoading(false)
  }
  useEffect(()=>{loadAudiences()},[])

  async function refreshAggregations(){
    setRefreshing(true);setError("")
    const {error}=await supabase.rpc("refresh_marketing_audience_aggregations")
    if(error)setError(error.message)
    else await loadAudiences()
    setRefreshing(false)
  }

  async function openAudience(audience) {
    setSelectedAudience(audience);setPage(0);setSearch("");setAudienceLeads([]);setLeadError("");setLeadsLoading(true)
    try {
      const supportedTypes = ["solar_no_contact_28_day_reengagement", "solar_no_contact_7_day_call_reengagement"]
      if (!supportedTypes.includes(audience.filters?.audienceType)) {
        setLeadError("Lead-list view is not available for this audience yet.")
        return
      }
      const callInactivityDays = Number(audience.filters?.callInactivityDays || 28)
      const smsInactivityDays = Number(audience.filters?.smsInactivityDays || 28)
      const callCutoff = new Date(Date.now() - callInactivityDays * 24 * 60 * 60 * 1000).getTime()
      const smsCutoff = new Date(Date.now() - smsInactivityDays * 24 * 60 * 60 * 1000).getTime()
      const candidates = []
      for (let from=0; ; from+=1000) {
        const {data,error} = await supabase.from("leads")
          .select("marketing_row_id,first_name,last_name,postcode,primary_phone_number,secondary_phone_number,lead_source,received_date_time,last_called_at,last_time_called,last_sms_sent_at,sms_marketing_opt_out,disposition,lead_type,hotkey_status")
          .eq("lead_type","Solar").eq("disposition","No Contact")
          .or('hotkey_status.is.null,hotkey_status.not.in.("Return Accepted","Return Open")')
          .range(from,from+999)
        if(error) throw error
        candidates.push(...(data||[]))
        if(!data || data.length<1000) break
      }
      const receivedCutoff = new Date()
      receivedCutoff.setFullYear(receivedCutoff.getFullYear() - 1)
      const inactive = candidates.filter(l => {
        const lastCall = l.last_called_at || l.last_time_called
        const callTime = lastCall ? new Date(lastCall).getTime() : 0
        const smsTime = l.last_sms_sent_at ? new Date(l.last_sms_sent_at).getTime() : 0
        const received = l.received_date_time ? new Date(l.received_date_time).getTime() : 0
        const hasMobile = isValidUkMobile(l.primary_phone_number) || isValidUkMobile(l.secondary_phone_number)
        return (!callTime || callTime < callCutoff) &&
          (!smsTime || smsTime < smsCutoff) &&
          l.sms_marketing_opt_out !== true &&
          received >= receivedCutoff.getTime() &&
          hasMobile
      })
      const ids = [...new Set(inactive.map(l=>l.marketing_row_id).filter(Boolean))]
      const booked = new Set()
      for(let i=0;i<ids.length;i+=500) {
        const {data,error} = await supabase.from("appointments").select("marketing_row_id").in("marketing_row_id",ids.slice(i,i+500)).not("appointment_date","is",null)
        if(error) throw error
        ;(data||[]).forEach(a=>booked.add(a.marketing_row_id))
      }
      const eligible = inactive.filter(l => !(l.marketing_row_id && booked.has(l.marketing_row_id)))
        .sort((a,b)=>receivedTime(b)-receivedTime(a))

      // Match the campaign preview exactly: newest eligible record per
      // customer name + postcode + valid mobile number.
      const uniqueLeads = new Map()
      eligible.forEach(lead => {
        const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ").trim().toLowerCase()
        const postcode = String(lead.postcode || "").replace(/\\s+/g, "").toLowerCase()
        const phoneValue = isValidUkMobile(lead.primary_phone_number) ? lead.primary_phone_number : lead.secondary_phone_number
        const phone = normalisePhone(phoneValue)
        const key = name && phone ? [name, postcode, phone].join("|") : lead.marketing_row_id
        if (!uniqueLeads.has(key)) uniqueLeads.set(key, lead)
      })
      setAudienceLeads([...uniqueLeads.values()])
    } catch(e) {
      console.error("Unable to load audience leads:",e)
      setLeadError(e?.message || "Unable to load audience leads.")
    } finally { setLeadsLoading(false) }
  }

  const visibleLeads = useMemo(()=>{
    const term=search.trim().toLowerCase()
    if(!term)return audienceLeads
    return audienceLeads.filter(l=>[l.first_name,l.last_name,l.postcode,l.primary_phone_number,l.secondary_phone_number,l.lead_source].some(v=>String(v||"").toLowerCase().includes(term)))
  },[audienceLeads,search])
  const pageCount=Math.max(1,Math.ceil(visibleLeads.length/PAGE_SIZE))
  const pageLeads=visibleLeads.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)
  const noContactAudiences = audiences.filter(a => a.filters?.audienceType === "no_contact_age_band")
  const reengagementAudience = audiences.find(a=>a.filters?.audienceType==="solar_no_contact_28_day_reengagement")
  const sevenDayAudience = audiences.find(a=>a.filters?.audienceType==="solar_no_contact_7_day_call_reengagement")
  const otherAudiences = audiences.filter(a => a.filters?.audienceType !== "no_contact_age_band" && a.filters?.audienceType !== "solar_no_contact_28_day_reengagement" && a.filters?.audienceType !== "solar_no_contact_7_day_call_reengagement")
  const ageBandLabel = band => band === "0_6" ? "0 to 6 months" : band === "6_12" ? "6 to 12 months" : "12 to 24 months"

  return <section style={{maxWidth:1400,margin:"0 auto",color:"#0f172a"}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginBottom:22}}>
      <div><h1 style={{fontSize:24,margin:0}}>Marketing audiences</h1><p style={{margin:"6px 0 0",color:"#64748b",fontSize:13}}>Saved audience segments and their live eligible lead lists.</p></div>
      <button onClick={refreshAggregations} disabled={refreshing||loading} style={{border:0,borderRadius:8,padding:"10px 14px",background:refreshing?"#94a3b8":"#12345a",color:"#fff",fontWeight:700,cursor:refreshing||loading?"default":"pointer"}}><RefreshCw size={14} style={{verticalAlign:"middle",marginRight:6}}/>{refreshing?"Refreshing…":"Refresh audience figures"}</button>
    </div>
    {error&&<div style={{padding:12,background:"#fef2f2",color:"#991b1b",borderRadius:8,marginBottom:12}}>{error}</div>}
    {selectedAudience ? <div style={{background:"#fff",border:"1px solid #e2e8f0",borderRadius:12,padding:17}}>
      <button onClick={()=>setSelectedAudience(null)} style={{display:"inline-flex",alignItems:"center",gap:7,border:0,background:"transparent",color:"#174477",fontWeight:700,cursor:"pointer",padding:"4px 0 14px"}}><ArrowLeft size={16}/> Back to audiences</button>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"start",gap:12,flexWrap:"wrap"}}>
        <div><h2 style={{fontSize:20,margin:"0 0 5px"}}>{selectedAudience.name}</h2><p style={{fontSize:12,color:"#64748b",margin:0}}>No contact in {selectedAudience.filters?.callInactivityDays || 28} days · No SMS in {selectedAudience.filters?.smsInactivityDays || 28} days · Sorted by newest lead received first</p></div>
        <button onClick={()=>openAudience(selectedAudience)} disabled={leadsLoading} style={{border:"1px solid #cbd5e1",borderRadius:8,padding:"8px 12px",background:"#fff",fontWeight:700,cursor:"pointer"}}><RefreshCw size={13} style={{verticalAlign:"middle",marginRight:6}}/>Refresh leads</button>
      </div>
      <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",margin:"16px 0"}}>
        <div style={{background:"#f0fdfa",padding:"10px 14px",borderRadius:9}}><div style={{fontSize:11,color:"#64748b"}}>Eligible leads</div><strong style={{fontSize:23,color:"#134e4a"}}>{leadsLoading?"…":audienceLeads.length.toLocaleString("en-GB")}</strong></div>
        <div style={{fontSize:11,color:"#64748b"}}>Excludes leads received more than 1 year ago, records without a valid UK mobile, recent calls or SMS, booked appointments, opt-outs and Return Accepted / Return Open.</div>
      </div>
      <div style={{position:"relative",maxWidth:420,marginBottom:12}}><Search size={15} style={{position:"absolute",left:10,top:11,color:"#94a3b8"}}/><input value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} placeholder="Search name, postcode, phone or source" style={{width:"100%",boxSizing:"border-box",padding:"9px 10px 9px 32px",border:"1px solid #cbd5e1",borderRadius:8,fontSize:12}}/></div>
      {leadError&&<div style={{padding:12,background:"#fef2f2",color:"#991b1b",borderRadius:8}}>{leadError}</div>}
      {leadsLoading?<p style={{color:"#64748b"}}>Loading eligible leads…</p>:!leadError&&<><div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12,minWidth:760}}>
        <thead><tr>{["Customer","Postcode","Phone","Lead source","Received","Last called","Last SMS"].map(x=><th key={x} style={{textAlign:"left",padding:"9px 8px",borderBottom:"1px solid #e2e8f0",color:"#64748b",whiteSpace:"nowrap"}}>{x}</th>)}</tr></thead>
        <tbody>{pageLeads.map((l,i)=><tr key={l.marketing_row_id||i}>{[<strong>{[l.first_name,l.last_name].filter(Boolean).join(" ")||"Unnamed"}</strong>,l.postcode||"—",l.primary_phone_number||l.secondary_phone_number||"—",l.lead_source||"—",dateLabel(l.received_date_time),dateLabel(l.last_called_at||l.last_time_called),dateLabel(l.last_sms_sent_at)].map((v,j)=><td key={j} style={{padding:"9px 8px",borderBottom:"1px solid #f1f5f9",whiteSpace:"nowrap"}}>{v}</td>)}</tr>)}</tbody>
      </table></div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,marginTop:12,fontSize:12,color:"#64748b"}}><span>Showing {visibleLeads.length? page*PAGE_SIZE+1:0}–{Math.min((page+1)*PAGE_SIZE,visibleLeads.length)} of {visibleLeads.length.toLocaleString("en-GB")}</span><div style={{display:"flex",gap:7}}><button disabled={page===0} onClick={()=>setPage(p=>Math.max(0,p-1))} style={{padding:"6px 10px",border:"1px solid #cbd5e1",borderRadius:7,background:"#fff"}}>Previous</button><button disabled={page+1>=pageCount} onClick={()=>setPage(p=>Math.min(pageCount-1,p+1))} style={{padding:"6px 10px",border:"1px solid #cbd5e1",borderRadius:7,background:"#fff"}}>Next</button></div></div></>}
    </div> : <>
      <div style={{background:"#fff",border:"1px solid #e2e8f0",borderRadius:12,padding:17,marginBottom:16}}>
        <h2 style={{fontSize:16,margin:"0 0 5px"}}>Audience development priority list</h2>
        <p style={{fontSize:12,color:"#64748b",margin:"0 0 13px"}}>Planned audiences to build next, in recommended order.</p>
        <ol style={{margin:0,paddingLeft:22,display:"grid",gap:10}}>
          <li><strong>No Contact – Windows and No Contact – Solar</strong><div style={{fontSize:12,color:"#64748b"}}>Separate the existing No Contact audiences by product, retaining the 0–6, 6–12 and 12–24 month age bands.</div></li>
          <li><strong>Contacted – Not Booked</strong><div style={{fontSize:12,color:"#64748b"}}>Leads successfully contacted but with no appointment booked.</div></li>
          <li><strong>Previous Appointment – Not Sold</strong><div style={{fontSize:12,color:"#64748b"}}>Leads who had an appointment but did not convert into a sale.</div></li>
          <li><strong>Old Leads – 24–48 Months</strong><div style={{fontSize:12,color:"#64748b"}}>Older enquiries, split by product for reactivation testing.</div></li>
          <li><strong>Call Back</strong><div style={{fontSize:12,color:"#64748b"}}>Leads with a Call Back disposition.</div></li>
          <li><strong>Quotes Not Sold</strong><div style={{fontSize:12,color:"#64748b"}}>Customers who received a quote but have not purchased.</div></li>
          <li><strong>Cancelled / Declined</strong><div style={{fontSize:12,color:"#64748b"}}>Previously engaged customers who cancelled or declined.</div></li>
          <li><strong>Cross-Sell Opportunities</strong><div style={{fontSize:12,color:"#64748b"}}>Existing Windows customers for Solar campaigns, and existing Solar customers for Windows campaigns.</div></li>
        </ol>
      </div>
      <div style={{background:"#fff",border:"1px solid #e2e8f0",borderRadius:12,padding:17}}>
        <h2 style={{fontSize:16,margin:"0 0 14px"}}>Saved audiences</h2>
        {loading?<p style={{color:"#64748b"}}>Loading…</p>:audiences.length===0?<p style={{color:"#64748b",fontSize:13}}>No audiences saved yet.</p>:<>
          {reengagementAudience&&<button onClick={()=>openAudience(reengagementAudience)} style={{display:"block",textAlign:"left",width:"100%",margin:"12px 0",padding:0,border:"1px solid #99c6bb",borderRadius:14,overflow:"hidden",background:"#fff",cursor:"pointer",boxShadow:"0 3px 10px rgba(15,35,65,0.07)"}}>
            <div style={{background:"#12345a",padding:"13px 15px",display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}><div><strong style={{fontSize:15,color:"#fff",display:"block"}}>{reengagementAudience.name}</strong><span style={{fontSize:10,color:"#d7e3f1"}}>Dynamic audience · rolling 28 days</span></div><span style={{fontSize:11,color:"#fff",fontWeight:700}}>View leads →</span></div>
            <div style={{padding:13,display:"flex",gap:18,flexWrap:"wrap",alignItems:"center"}}><div><div style={{fontSize:10,color:"#64748b"}}>Rules</div><strong style={{fontSize:12}}>Solar · No Contact · No call in 28 days · No SMS in 7 days</strong></div><div><div style={{fontSize:10,color:"#64748b"}}>Exclusions</div><strong style={{fontSize:12}}>Booked · Opted out · Return Accepted / Open</strong></div></div>
          </button>}
          {sevenDayAudience&&<button onClick={()=>openAudience(sevenDayAudience)} style={{display:"block",textAlign:"left",width:"100%",margin:"12px 0",padding:0,border:"1px solid #99c6bb",borderRadius:14,overflow:"hidden",background:"#fff",cursor:"pointer",boxShadow:"0 3px 10px rgba(15,35,65,0.07)"}}>
            <div style={{background:"#245789",padding:"13px 15px",display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}><div><strong style={{fontSize:15,color:"#fff",display:"block"}}>{sevenDayAudience.name}</strong><span style={{fontSize:10,color:"#d7e3f1"}}>Dynamic audience · 7-day No Contact</span></div><span style={{fontSize:11,color:"#fff",fontWeight:700}}>View leads →</span></div>
            <div style={{padding:13,display:"flex",gap:18,flexWrap:"wrap",alignItems:"center"}}><div><div style={{fontSize:10,color:"#64748b"}}>Rules</div><strong style={{fontSize:12}}>Solar · No Contact · No contact in 7 days · No SMS in 7 days</strong></div><div><div style={{fontSize:10,color:"#64748b"}}>Exclusions</div><strong style={{fontSize:12}}>Booked · Opted out · Return Accepted / Open</strong></div></div>
          </button>}
          {noContactAudiences.length>0&&<div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:14,alignItems:"start",margin:"14px 0"}}>
            {noContactAudiences.sort((a,b) => (["0_6","6_12","12_24"].indexOf(a.filters?.ageBand)-["0_6","6_12","12_24"].indexOf(b.filters?.ageBand))).map(a=><div key={a.id} style={{minWidth:0,border:"1px solid #cbd5e1",borderRadius:14,overflow:"hidden",background:"#fff",boxShadow:"0 3px 10px rgba(15,35,65,0.07)"}}>
              <div style={{background:"#12345a",padding:"13px 15px"}}><strong style={{fontSize:15,color:"#fff",display:"block"}}>{ageBandLabel(a.filters?.ageBand)}</strong><span style={{fontSize:10,color:"#d7e3f1"}}>No Contact audience</span></div>
              <div style={{padding:12}}><div style={{fontSize:10,color:"#64748b",marginBottom:9}}>Last calculated: {a.aggregated_at?new Date(a.aggregated_at).toLocaleString("en-GB"):"Not yet calculated"}</div>
                <div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:6,marginBottom:10}}><div style={{background:"#f0fdfa",borderRadius:8,padding:9}}><div style={{fontSize:10,color:"#64748b"}}>Total leads</div><strong style={{fontSize:21,color:"#134e4a"}}>{Number(a.aggregation?.total_leads||0).toLocaleString("en-GB")}</strong></div><div style={{background:"#f8fafc",borderRadius:8,padding:9}}><div style={{fontSize:10,color:"#64748b"}}>UK mobiles</div><strong style={{fontSize:19}}>{Number(a.aggregation?.unique_uk_mobile_numbers||0).toLocaleString("en-GB")}</strong></div><div style={{background:"#f8fafc",borderRadius:8,padding:9}}><div style={{fontSize:10,color:"#64748b"}}>Emails</div><strong style={{fontSize:19}}>{Number(a.aggregation?.unique_email_addresses||0).toLocaleString("en-GB")}</strong></div></div>
              </div>
            </div>)}
          </div>}
          {otherAudiences.map(a=><div key={a.id} style={{margin:"14px 0",border:"1px solid #cbd5e1",borderRadius:14,padding:14}}><strong style={{display:"block",fontSize:13,color:"#0f172a"}}>{a.name}</strong><span style={{display:"block",fontSize:11,color:"#64748b",marginTop:3}}>{a.description||"No description"}</span></div>)}
        </>}
      </div>
    </>}
    <p style={{fontSize:11,color:"#64748b",marginTop:14}}>Audience membership is calculated live when you open it. No messages are sent from this page.</p>
  </section>
}


function CampaignPerformanceTable() {
  const today = new Date()
  const toIsoDate = d => d.toISOString().slice(0,10)
  const [fromDate,setFromDate] = useState(toIsoDate(new Date(today.getTime()-29*86400000)))
  const [toDate,setToDate] = useState(toIsoDate(today))
  const [rows,setRows] = useState([])
  const [loading,setLoading] = useState(false)
  const [error,setError] = useState("")
  async function load() {
    if (!fromDate || !toDate || fromDate > toDate) { setError("Choose a valid date range."); return }
    setLoading(true); setError("")
    try {
      const start = new Date(fromDate+"T00:00:00").toISOString()
      const end = new Date(new Date(toDate+"T00:00:00").getTime()+86400000).toISOString()
      const fetchAll = async query => {
        const all=[]
        for(let offset=0;;offset+=1000) {
          const {data,error}=await query.range(offset,offset+999)
          if(error) throw error
          all.push(...(data||[]))
          if(!data || data.length<1000) break
        }
        return all
      }
      const outbound = await fetchAll(supabase.from("sms_messages").select("id,marketing_row_id,campaign_id,campaign_name,direction,status,sent_at,message_cost,message_parts").eq("direction","outbound").gte("sent_at",start).lt("sent_at",end).order("sent_at",{ascending:true}))
      const inbound = await fetchAll(supabase.from("sms_messages").select("marketing_row_id,direction,status,received_at,message_body").eq("direction","inbound").gte("received_at",start).lt("received_at",end).order("received_at",{ascending:true}))
      const groups = new Map()
      const ensure = (id,name) => {
        const key=id||("legacy:"+name)
        if(!groups.has(key)) groups.set(key,{id:key,name:name||"Unassigned / historical",sent:0,cost:0,recipients:new Set(),optOutLeads:new Set(),replyLeads:new Set()})
        return groups.get(key)
      }
      outbound.forEach(m=>{
        const g=ensure(m.campaign_id,m.campaign_name)
        if(m.status==="sent") {
          g.sent+=Number(m.message_parts||1)
          g.cost+=Number(m.message_cost||0)
          if(m.marketing_row_id) g.recipients.add(m.marketing_row_id)
        }
      })
      const sentByLead = new Map()
      outbound.filter(m=>m.status==="sent" && m.marketing_row_id).forEach(m=>{
        const list=sentByLead.get(m.marketing_row_id)||[]
        list.push(m); sentByLead.set(m.marketing_row_id,list)
      })
      const stopPattern=/^(STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT)$/i
      inbound.forEach(reply=>{
        if(!reply.marketing_row_id) return
        const prior=(sentByLead.get(reply.marketing_row_id)||[]).filter(m=>new Date(m.sent_at).getTime()<=new Date(reply.received_at).getTime())
        const latest=prior[prior.length-1]
        if(!latest) return
        const g=ensure(latest.campaign_id,latest.campaign_name)
        if(stopPattern.test(String(reply.message_body||"").trim())) g.optOutLeads.add(reply.marketing_row_id)
        else g.replyLeads.add(reply.marketing_row_id)
      })
      setRows([...groups.values()].map(g=>({
        ...g,
        recipients:g.recipients.size,
        optOuts:g.optOutLeads.size,
        replies:[...g.replyLeads].filter(id=>!g.optOutLeads.has(id)).length
      })).sort((a,b)=>a.name.localeCompare(b.name)))
    } catch(e) { setError(e.message||"Unable to load campaign performance.") }
    finally { setLoading(false) }
  }
  useEffect(()=>{load()},[])
  const money=n=>"£"+Number(n||0).toFixed(2)
  const pct=(n,d)=>d?((n/d)*100).toFixed(1)+"%":"—"
  const total=rows.reduce((s,r)=>({sent:s.sent+r.sent,cost:s.cost+r.cost,recipients:s.recipients+r.recipients,optOuts:s.optOuts+r.optOuts,replies:s.replies+r.replies}),{sent:0,cost:0,recipients:0,optOuts:0,replies:0})
  const cell={padding:10,borderBottom:"1px solid #f1f5f9"}
  return <div style={{marginTop:22,borderTop:"1px solid #e2e8f0",paddingTop:18}}>
    <h3 style={{margin:"0 0 6px"}}>Campaign performance</h3>
    <p style={{fontSize:12,color:"#64748b",margin:"0 0 12px"}}>SMS activity, ClickSend spend, opt-outs and replies attributed to the most recent campaign message sent to each customer. Response percentages use unique recipients as the denominator.</p>
    <div style={{display:"flex",gap:10,alignItems:"end",flexWrap:"wrap",marginBottom:14}}>
      <label style={{display:"grid",gap:4,fontSize:12,fontWeight:700}}>From<input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)}/></label>
      <label style={{display:"grid",gap:4,fontSize:12,fontWeight:700}}>To<input type="date" value={toDate} onChange={e=>setToDate(e.target.value)}/></label>
      <button onClick={load} disabled={loading}>{loading?"Loading…":"Apply date range"}</button>
    </div>
    {error&&<div style={{padding:10,background:"#fef2f2",color:"#991b1b",borderRadius:8,marginBottom:10}}>{error}</div>}
    <div style={{overflowX:"auto"}}>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:12,minWidth:950}}>
        <thead><tr>{["Campaign","Texts sent","Spend","Opt-outs","Opt-out %","Replies (not opted out)","Reply %"].map(h=><th key={h} style={{textAlign:"left",padding:10,borderBottom:"1px solid #e2e8f0",color:"#64748b"}}>{h}</th>)}</tr></thead>
        <tbody>{loading?<tr><td colSpan={7} style={{padding:14}}>Loading campaign performance…</td></tr>:rows.length===0?<tr><td colSpan={7} style={{padding:14,color:"#64748b"}}>No campaign activity in this date range.</td></tr>:rows.map(r=><tr key={r.id}><td style={{...cell,fontWeight:650}}>{r.name}</td><td style={cell}>{r.sent.toLocaleString("en-GB")}</td><td style={cell}>{money(r.cost)}</td><td style={cell}>{r.optOuts.toLocaleString("en-GB")}</td><td style={cell}>{pct(r.optOuts,r.recipients)}</td><td style={cell}>{r.replies.toLocaleString("en-GB")}</td><td style={cell}>{pct(r.replies,r.recipients)}</td></tr>)}</tbody>
        {rows.length>0&&<tfoot><tr><td style={{padding:10,fontWeight:800}}>Total</td><td style={{padding:10,fontWeight:800}}>{total.sent.toLocaleString("en-GB")}</td><td style={{padding:10,fontWeight:800}}>{money(total.cost)}</td><td style={{padding:10,fontWeight:800}}>{total.optOuts.toLocaleString("en-GB")}</td><td style={{padding:10,fontWeight:800}}>{pct(total.optOuts,total.recipients)}</td><td style={{padding:10,fontWeight:800}}>{total.replies.toLocaleString("en-GB")}</td><td style={{padding:10,fontWeight:800}}>{pct(total.replies,total.recipients)}</td></tr></tfoot>}
      </table>
    </div>
  </div>
}

function CampaignsTab() {
  const [campaigns,setCampaigns]=useState([]),[audiences,setAudiences]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState("")
  const [campaignId,setCampaignId]=useState(""),[audienceId,setAudienceId]=useState(""),[quantity,setQuantity]=useState("50"),[leads,setLeads]=useState([]),[previewLoading,setPreviewLoading]=useState(false),[sending,setSending]=useState(false),[confirm,setConfirm]=useState(false),[progress,setProgress]=useState(null),[result,setResult]=useState(null)
  const [editing,setEditing]=useState(null),[draft,setDraft]=useState("")
  async function load(){
    setLoading(true);setError("")
    const [c,a]=await Promise.all([supabase.from("sms_campaigns").select("*").order("created_at",{ascending:false}),supabase.from("marketing_audiences").select("id,name,filters")])
    if(c.error)setError(c.error.message);else{setCampaigns(c.data||[]);setCampaignId(v=>v||c.data?.[0]?.id||"")}
    if(a.error)setError(a.error.message);else{setAudiences(a.data||[]);setAudienceId(v=>v||a.data?.find(x=>x.filters?.audienceType==="solar_no_contact_28_day_reengagement")?.id||"")}
    setLoading(false)
  }
  useEffect(()=>{load()},[])
  async function preview(audience){
    setLeads([]);setResult(null);setConfirm(false)
    if(!audience)return
    const supportedAudienceTypes = ["solar_no_contact_28_day_reengagement", "solar_no_contact_7_day_call_reengagement"]
    if(!supportedAudienceTypes.includes(audience.filters?.audienceType)){setError("Live sending is currently supported for the Solar 28-day and Solar 7-day re-engagement audiences.");return}
    setPreviewLoading(true);setError("")
    try{
      const callInactivityDays=Number(audience.filters?.callInactivityDays||28)
      const smsInactivityDays=Number(audience.filters?.smsInactivityDays||28)
      const callCutoff=Date.now()-callInactivityDays*86400000
      const smsCutoff=Date.now()-smsInactivityDays*86400000
      const rows=[]
      for(let from=0;;from+=1000){
        const {data,error}=await supabase.from("leads").select("marketing_row_id,first_name,last_name,postcode,primary_phone_number,secondary_phone_number,received_date_time,last_called_at,last_time_called,last_sms_sent_at,sms_marketing_opt_out,hotkey_status,lead_type,disposition").eq("lead_type","Solar").eq("disposition","No Contact").or('hotkey_status.is.null,hotkey_status.not.in.("Return Accepted","Return Open")').range(from,from+999)
        if(error)throw error;rows.push(...(data||[]));if(!data||data.length<1000)break
      }
      const receivedCutoff=new Date();receivedCutoff.setFullYear(receivedCutoff.getFullYear()-1);const inactive=rows.filter(l=>{const c=l.last_called_at||l.last_time_called,ct=c?new Date(c).getTime():0,st=l.last_sms_sent_at?new Date(l.last_sms_sent_at).getTime():0,received=l.received_date_time?new Date(l.received_date_time).getTime():0;return (!ct||ct<callCutoff)&&(!st||st<smsCutoff)&&l.sms_marketing_opt_out!==true&&received>=receivedCutoff.getTime()&&(isValidUkMobile(l.primary_phone_number)||isValidUkMobile(l.secondary_phone_number))})
      const ids=[...new Set(inactive.map(l=>l.marketing_row_id).filter(Boolean))],booked=new Set()
      for(let i=0;i<ids.length;i+=500){const {data,error}=await supabase.from("appointments").select("marketing_row_id").in("marketing_row_id",ids.slice(i,i+500)).not("appointment_date","is",null);if(error)throw error;(data||[]).forEach(x=>booked.add(x.marketing_row_id))}
      const unique=new Map()
      inactive.forEach(l=>{if(l.marketing_row_id&&booked.has(l.marketing_row_id))return;const phone=isValidUkMobile(l.primary_phone_number)?normalisePhone(l.primary_phone_number):normalisePhone(l.secondary_phone_number);if(!phone)return;const n=[l.first_name,l.last_name].filter(Boolean).join(" ").toLowerCase(),p=String(l.postcode||"").replace(/\s+/g,"").toLowerCase(),key=n?[n,p,phone].join("|"):l.marketing_row_id;if(!unique.has(key))unique.set(key,l)})
      setLeads([...unique.values()].sort((x,y)=>receivedTime(y)-receivedTime(x)))
    }catch(e){setError(e.message||"Unable to load recipients.")}finally{setPreviewLoading(false)}
  }
  useEffect(()=>{if(audienceId)preview(audiences.find(x=>x.id===audienceId))},[audienceId,audiences])
  const campaign=campaigns.find(x=>x.id===campaignId),audience=audiences.find(x=>x.id===audienceId),count=Math.min(500,Math.max(0,Number.parseInt(quantity,10)||0),leads.length)
  const parts=t=>{const g=/^[\x00-\x7F]*$/.test(t),one=g?160:70,m=g?153:67;return t.length<=one?1:Math.ceil(t.length/m)}
  async function send(){
    if(!campaign||!count||sending)return
    setSending(true);setConfirm(false);setError("");setResult(null)
    try{
      const {data,error}=await supabase.auth.getSession(),token=data?.session?.access_token
      if(error||!token)throw Error("Please sign in again before sending.")
      let sent=0,failed=0;const failures=[];setProgress({done:0,total:count})
      for(const lead of leads.slice(0,count)){
        try{const r=await fetch("/api/clicksend/send",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({marketingRowId:lead.marketing_row_id,message:campaign.message_template,campaignId:campaign.id,audienceId:audience.id})}),j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||"Send failed");sent++}
        catch(e){failed++;failures.push(([lead.first_name,lead.last_name].filter(Boolean).join(" ")||lead.marketing_row_id)+": "+e.message)}
        setProgress({done:sent+failed,total:count})
      }
      setResult({sent,failed,failures})
      await supabase.from("sms_campaigns").update({status:"sent",recipient_count:count,sent_count:sent,failed_count:failed,sent_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",campaign.id)
      await load()
      // Recalculate the live audience after the send. The send endpoint stamps
      // last_sms_sent_at for each successful message, so those leads drop out
      // of the rolling 28-day audience immediately; failed sends remain eligible.
      await preview(audience)
    }catch(e){setError(e.message||"Unable to send campaign.")}finally{setSending(false);setProgress(null)}
  }
  async function save(c){const {error}=await supabase.from("sms_campaigns").update({message_template:draft.trim(),updated_at:new Date().toISOString()}).eq("id",c.id);if(error)setError(error.message);else{setEditing(null);await load()}}
  return <section style={{background:"#fff",border:"1px solid #e2e8f0",borderRadius:12,padding:20}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginBottom:16}}><div><h2 style={{margin:0,fontSize:20}}>SMS campaigns</h2><p style={{margin:"6px 0 0",fontSize:13,color:"#64748b"}}>Choose a campaign, audience and batch size before sending.</p></div><button onClick={load} disabled={loading||sending}>Refresh</button></div>
    {error&&<div style={{padding:12,background:"#fef2f2",color:"#991b1b",borderRadius:8,marginBottom:12}}>{error}</div>}
    {loading?<p>Loading campaigns…</p>:<>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:12}}>
        <label style={{display:"grid",gap:6,fontSize:12,fontWeight:700}}>Campaign<select value={campaignId} onChange={e=>setCampaignId(e.target.value)}><option value="">Choose campaign</option>{campaigns.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label style={{display:"grid",gap:6,fontSize:12,fontWeight:700}}>Audience<select value={audienceId} onChange={e=>setAudienceId(e.target.value)}><option value="">Choose audience</option>{audiences.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label style={{display:"grid",gap:6,fontSize:12,fontWeight:700}}>Number of recipients<input type="number" min="1" max="500" value={quantity} onChange={e=>setQuantity(e.target.value)}/><small>Maximum 500 per batch.</small></label>
      </div>
      {campaign&&<div style={{marginTop:14,padding:13,background:"#f8fafc",borderRadius:9}}><strong>Message preview</strong><p style={{whiteSpace:"pre-wrap",fontSize:13}}>{campaign.message_template}</p><small>{campaign.message_template.length} characters · {parts(campaign.message_template)} SMS part(s) per recipient</small></div>}
      <div style={{display:"flex",gap:14,flexWrap:"wrap",margin:"14px 0"}}><div><small>Eligible recipients</small><div style={{fontSize:22,fontWeight:800}}>{previewLoading?"…":leads.length}</div></div><div><small>Selected batch</small><div style={{fontSize:22,fontWeight:800}}>{previewLoading?"…":count}</div></div><small>Excludes leads received more than 1 year ago, records without a valid UK mobile, opt-outs, booked appointments, leads contacted by phone in the last {audience?.filters?.callInactivityDays||28} days or SMS in the last {audience?.filters?.smsInactivityDays||28} days, and Return Accepted / Return Open. Successfully sent leads are removed automatically.</small></div>
      {progress&&<p>Sending: {progress.done} of {progress.total}</p>}
      {result&&<div style={{padding:12,background:"#f0fdf4",borderRadius:8}}><strong>Batch complete</strong><p>Sent: {result.sent} · Failed: {result.failed}</p>{result.failures.length>0&&<details><summary>Failed messages</summary><ul>{result.failures.map((x,i)=><li key={i}>{x}</li>)}</ul></details>}</div>}
      {!confirm?<button disabled={sending||previewLoading||!campaign||!count||!campaign.message_template?.trim()} onClick={()=>setConfirm(true)}>Send {count} SMS</button>:<div style={{padding:14,background:"#fffbeb",borderRadius:9}}><strong>Confirm sending {count} messages?</strong><p>Campaign: {campaign?.name}. Audience: {audience?.name}. Real SMS messages will be sent and ClickSend charges will apply.</p><button disabled={sending} onClick={send}>Confirm and send</button> <button onClick={()=>setConfirm(false)} disabled={sending}>Cancel</button></div>}
    </>}
    <CampaignPerformanceTable/>\n    <div style={{borderTop:"1px solid #e2e8f0",marginTop:22,paddingTop:18}}><h3>Saved campaign templates</h3>{campaigns.map(c=><article key={c.id} style={{border:"1px solid #dbe3ed",borderRadius:10,padding:14,marginBottom:10}}><strong>{c.name}</strong><div style={{fontSize:11,color:"#64748b"}}>Linked audience: {audiences.find(x=>x.id===c.audience_id)?.name||"Not found"} · Status: {c.status}</div>{editing?.id===c.id?<><textarea value={draft} onChange={e=>setDraft(e.target.value)} rows={4}/><button onClick={()=>save(c)} disabled={!draft.trim()}>Save template</button><button onClick={()=>setEditing(null)}>Cancel</button></>:<button onClick={()=>{setEditing(c);setDraft(c.message_template)}}>Edit message</button>}</article>)}</div>
  </section>
}
export default function MarketingAudiences() {
  const [activeTab, setActiveTab] = useState("inbox")
  const tabs = [
    { id: "inbox", label: "SMS Inbox", icon: MessageSquare, description: "View customer SMS conversations and message history." },
    { id: "audiences", label: "Audiences", icon: Users, description: "Build and review saved customer segments." },
    { id: "campaigns", label: "Campaigns", icon: Send, description: "Plan and manage SMS campaigns." },
  ]
  return <section style={{ minWidth: 0, color: "#0f172a" }}>
    <DigitalPageHeader title="Email/SMS Campaigns" subtitle="Manage audiences, SMS campaigns, and customer conversations."/>
    <nav aria-label="Email and SMS sections" style={{ display: "flex", alignItems: "stretch", gap: 8, marginBottom: 16, padding: 6, background: "#eaf0f7", border: "1px solid #d8e2ee", borderRadius: 12, overflowX: "auto" }}>
      {tabs.map(({ id, label, icon: Icon, description }) => {
        const active = activeTab === id
        return <button key={id} type="button" role="tab" aria-selected={active} onClick={() => setActiveTab(id)} title={description} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 9, flex: "1 0 150px", minHeight: 44, padding: "10px 16px", border: active ? "1px solid #c6d6e8" : "1px solid transparent", borderRadius: 9, background: active ? "#fff" : "transparent", color: active ? "#173b69" : "#60748d", boxShadow: active ? "0 2px 5px rgba(23,59,105,.09)" : "none", fontSize: 12, fontWeight: active ? 800 : 650, cursor: "pointer", whiteSpace: "nowrap" }}><Icon size={16}/>{label}</button>
      })}
    </nav>
    {activeTab === "audiences" ? <AudienceTab/> : activeTab === "inbox" ? <SMSInbox embedded/> : <CampaignsTab/>}
    <style>{'@media(max-width:700px){.email-campaigns-workspace select{min-width:0!important;max-width:55vw!important}}'}</style>
  </section>
}
