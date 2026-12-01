import React, { useEffect, useMemo, useState } from "react"
import { supabase } from "../lib/supabase"
import { Users, Send, MessageSquare, ArrowLeft, RefreshCw, Search } from "lucide-react"
import SMSInbox from "./SMSInbox"
import DigitalPageHeader from "../components/DigitalPageHeader"

const PAGE_SIZE = 50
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
      if (audience.filters?.audienceType !== "solar_no_contact_28_day_reengagement") {
        setLeadError("Lead-list view is currently available for the Solar 28-day re-engagement audience.")
        return
      }
      const cutoff = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString()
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
      const inactive = candidates.filter(l => {
        const lastCall = l.last_called_at || l.last_time_called
        const callTime = lastCall ? new Date(lastCall).getTime() : 0
        const smsTime = l.last_sms_sent_at ? new Date(l.last_sms_sent_at).getTime() : 0
        return (!callTime || callTime < Date.parse(cutoff)) && (!smsTime || smsTime < Date.parse(cutoff))
      })
      const ids = [...new Set(inactive.map(l=>l.marketing_row_id).filter(Boolean))]
      const booked = new Set()
      for(let i=0;i<ids.length;i+=500) {
        const {data,error} = await supabase.from("appointments").select("marketing_row_id").in("marketing_row_id",ids.slice(i,i+500)).not("appointment_date","is",null)
        if(error) throw error
        ;(data||[]).forEach(a=>booked.add(a.marketing_row_id))
      }
      const eligible = inactive.filter(l => {
        if(l.marketing_row_id && booked.has(l.marketing_row_id)) return false
        return l.sms_marketing_opt_out !== true
      }).sort((a,b)=>receivedTime(b)-receivedTime(a))

      // Imported lead data can contain multiple rows for the same customer.
      // Keep the newest received eligible record for each name + postcode + phone.
      const uniqueLeads = new Map()
      eligible.forEach(lead => {
        const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ").trim().toLowerCase()
        const postcode = String(lead.postcode || "").replace(/\\s+/g, "").toLowerCase()
        const phone = normalisePhone(lead.primary_phone_number) || normalisePhone(lead.secondary_phone_number)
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
  const otherAudiences = audiences.filter(a => a.filters?.audienceType !== "no_contact_age_band" && a.filters?.audienceType !== "solar_no_contact_28_day_reengagement")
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
        <div><h2 style={{fontSize:20,margin:"0 0 5px"}}>{selectedAudience.name}</h2><p style={{fontSize:12,color:"#64748b",margin:0}}>Rolling 28-day inactivity · Sorted by newest lead received first</p></div>
        <button onClick={()=>openAudience(selectedAudience)} disabled={leadsLoading} style={{border:"1px solid #cbd5e1",borderRadius:8,padding:"8px 12px",background:"#fff",fontWeight:700,cursor:"pointer"}}><RefreshCw size={13} style={{verticalAlign:"middle",marginRight:6}}/>Refresh leads</button>
      </div>
      <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",margin:"16px 0"}}>
        <div style={{background:"#f0fdfa",padding:"10px 14px",borderRadius:9}}><div style={{fontSize:11,color:"#64748b"}}>Eligible leads</div><strong style={{fontSize:23,color:"#134e4a"}}>{leadsLoading?"…":audienceLeads.length.toLocaleString("en-GB")}</strong></div>
        <div style={{fontSize:11,color:"#64748b"}}>Excludes recent calls, recent SMS, booked appointments, SMS opt-outs and Return Accepted / Return Open.</div>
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
            <div style={{padding:13,display:"flex",gap:18,flexWrap:"wrap",alignItems:"center"}}><div><div style={{fontSize:10,color:"#64748b"}}>Rules</div><strong style={{fontSize:12}}>Solar · No Contact · No call in 28 days · No SMS in 28 days</strong></div><div><div style={{fontSize:10,color:"#64748b"}}>Exclusions</div><strong style={{fontSize:12}}>Booked · Opted out · Return Accepted / Open</strong></div></div>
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


function CampaignsTab() {
  const [campaigns,setCampaigns]=useState([])
  const [audiences,setAudiences]=useState([])
  const [loading,setLoading]=useState(true)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState("")
  const [editing,setEditing]=useState(null)
  const [draft,setDraft]=useState("")
  async function load(){
    setLoading(true);setError("")
    const [campaignResult,audienceResult]=await Promise.all([
      supabase.from("sms_campaigns").select("*").order("created_at",{ascending:false}),
      supabase.from("marketing_audiences").select("id,name")
    ])
    if(campaignResult.error) setError(campaignResult.error.message)
    else setCampaigns(campaignResult.data||[])
    if(audienceResult.error) setError(audienceResult.error.message)
    else setAudiences(audienceResult.data||[])
    setLoading(false)
  }
  useEffect(()=>{load()},[])
  async function save(){
    if(!editing || !draft.trim() || saving)return
    setSaving(true);setError("")
    const {error}=await supabase.from("sms_campaigns").update({message_template:draft.trim(),updated_at:new Date().toISOString()}).eq("id",editing.id)
    if(error)setError(error.message)
    else {setEditing(null);await load()}
    setSaving(false)
  }
  const campaignAudience = id => audiences.find(a=>a.id===id)?.name || "Audience not found"
  const smsParts = text => {
    const gsm = /^[\x00-\x7F]*$/.test(text)
    const limit = gsm ? 160 : 70
    const concatLimit = gsm ? 153 : 67
    return text.length <= limit ? 1 : Math.ceil(text.length/concatLimit)
  }
  return <section style={{background:"#fff",border:"1px solid #e2e8f0",borderRadius:12,padding:20}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginBottom:16}}>
      <div><h2 style={{margin:0,fontSize:20}}>SMS campaigns</h2><p style={{margin:"6px 0 0",fontSize:13,color:"#64748b"}}>Saved campaign drafts and their linked audiences.</p></div>
      <button onClick={load} disabled={loading} style={{border:"1px solid #cbd5e1",borderRadius:8,padding:"9px 12px",background:"#fff",fontWeight:700,cursor:"pointer"}}><RefreshCw size={14} style={{verticalAlign:"middle",marginRight:6}}/>Refresh</button>
    </div>
    {error&&<div style={{padding:12,background:"#fef2f2",color:"#991b1b",borderRadius:8,marginBottom:12}}>{error}</div>}
    {loading?<p style={{color:"#64748b"}}>Loading campaigns…</p>:campaigns.length===0?<p style={{color:"#64748b"}}>No SMS campaigns have been created yet.</p>:campaigns.map(c=><article key={c.id} style={{border:"1px solid #dbe3ed",borderRadius:12,padding:16,marginBottom:12}}>
      <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",alignItems:"start"}}>
        <div><div style={{fontSize:17,fontWeight:800}}>{c.name}</div><div style={{fontSize:12,color:"#64748b",marginTop:4}}>Audience: {campaignAudience(c.audience_id)}</div></div>
        <span style={{fontSize:11,fontWeight:800,textTransform:"uppercase",background:"#f1f5f9",borderRadius:20,padding:"6px 10px",color:"#334155"}}>{c.status}</span>
      </div>
      <div style={{marginTop:14,background:"#f8fafc",border:"1px solid #e2e8f0",borderRadius:9,padding:13,fontSize:13,lineHeight:1.6,whiteSpace:"pre-wrap"}}>{c.message_template}</div>
      <div style={{display:"flex",gap:18,flexWrap:"wrap",fontSize:11,color:"#64748b",marginTop:10}}><span>{c.message_template.length} characters</span><span>Estimated SMS parts: {smsParts(c.message_template)}</span><span>Created: {new Date(c.created_at).toLocaleDateString("en-GB")}</span></div>
      {editing?.id===c.id?<div style={{marginTop:12}}>
        <textarea value={draft} onChange={e=>setDraft(e.target.value)} rows={5} maxLength={1600} style={{width:"100%",boxSizing:"border-box",border:"1px solid #cbd5e1",borderRadius:8,padding:11,font:"inherit",fontSize:13}}/>
        <div style={{display:"flex",gap:8,marginTop:9}}><button onClick={save} disabled={saving||!draft.trim()} style={{border:0,borderRadius:8,padding:"9px 13px",background:"#12345a",color:"#fff",fontWeight:700}}>{saving?"Saving…":"Save template"}</button><button onClick={()=>setEditing(null)} style={{border:"1px solid #cbd5e1",borderRadius:8,padding:"9px 13px",background:"#fff"}}>Cancel</button></div>
      </div>:<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginTop:12}}><button onClick={()=>{setEditing(c);setDraft(c.message_template)}} style={{border:"1px solid #cbd5e1",borderRadius:8,padding:"8px 12px",background:"#fff",fontWeight:700}}>Edit message</button><span style={{fontSize:11,color:"#64748b"}}>Draft only · No messages have been sent</span></div>}
    </article>)}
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
