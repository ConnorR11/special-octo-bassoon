import React, { useCallback, useEffect, useMemo, useState } from "react"
import { RefreshCw, Search, Zap, AlertCircle } from "lucide-react"
import { supabase } from "../lib/supabase"

const PAGE_SIZE = 50
const money = value => Number(value) ? Number(value).toLocaleString("en-GB", { style:"currency", currency:"GBP", maximumFractionDigits:0 }) : "—"
const dateLabel = value => value ? new Date(value).toLocaleDateString("en-GB") : "—"

const dnoProviderFromMpan = value => {
  const core = String(value || "").replace(/\\D/g, "")
  if (core.length !== 13) return "—"
  const providers = {
    "10": "Eastern Power Networks", "11": "East Midlands Distribution",
    "12": "London Power Networks", "13": "SP Manweb",
    "14": "National Grid Electricity Distribution (East Midlands)",
    "15": "Northern Powergrid", "16": "Scottish Hydro Electric Power Distribution",
    "17": "Southern Electric Power Distribution", "18": "SP Distribution",
    "19": "UK Power Networks (South Eastern)",
    "20": "National Grid Electricity Distribution (South Wales)",
    "21": "National Grid Electricity Distribution (South West)",
    "22": "Northern Powergrid (Yorkshire)",
  }
  return providers[core.slice(0, 2)] || "Other / unrecognised distributor ID"
}

export default function MissingMPAN({ onSelectDeal }) {
  const [rows,setRows] = useState([])
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState("")
  const [search,setSearch] = useState("")
  const [filter,setFilter] = useState("either")
  const [page,setPage] = useState(0)
  const [saving,setSaving] = useState({})
  const [saveMessage,setSaveMessage] = useState("")

  const load = useCallback(async () => {
    if (!supabase) { setError("Supabase is not configured."); setLoading(false); return }
    setLoading(true); setError("")
    try {
      const { data, error: queryError } = await supabase.from("deals")
        .select("id,contract_number,customer_name,phone,postcode,address,product,sale_date,pipedrive_stage,salesperson_name,net_value,mpan,export_mpan")
        .ilike("product","%solar%")
        .order("sale_date",{ascending:false})
        .limit(5000)
      if (queryError) throw queryError
      setRows((data||[]).filter(d => {
        const stage = String(d.pipedrive_stage || "").trim().toLowerCase()
        const excludedStage = stage === "customer cancelled" || stage === "decline"
        const missingMpan = !String(d.mpan || "").trim() || !String(d.export_mpan || "").trim()
        return missingMpan && !excludedStage
      }))
    } catch (e) {
      console.error("Unable to load solar deals with missing MPANs:",e)
      setError(e?.message || "Unable to load solar deals.")
    } finally { setLoading(false) }
  },[])

  useEffect(()=>{load()},[load])

  const saveMpan = async (dealId, field, value) => {
    const key = `${dealId}:${field}`
    const cleanValue = String(value || "").trim().replace(/\\s+/g, "") || null
    setSaving(current => ({ ...current, [key]: true }))
    setSaveMessage("")
    try {
      const { error: updateError } = await supabase.from("deals")
        .update({ [field]: cleanValue, updated_at: new Date().toISOString() })
        .eq("id", dealId)
      if (updateError) throw updateError
      setRows(current => current.map(row => row.id === dealId ? { ...row, [field]: cleanValue } : row))
      setSaveMessage("MPAN details saved.")
    } catch (e) {
      console.error(`Unable to save ${field}:`, e)
      setSaveMessage(e?.message || "Unable to save MPAN details. Please try again.")
      await load()
    } finally {
      setSaving(current => ({ ...current, [key]: false }))
    }
  }

  const filtered = useMemo(()=>rows.filter(d=>{
    const missingMpan = !String(d.mpan||"").trim()
    const missingExport = !String(d.export_mpan||"").trim()
    const matchesType = filter==="either" || (filter==="mpan" && missingMpan) || (filter==="export" && missingExport) || (filter==="both" && missingMpan && missingExport)
    const q=search.trim().toLowerCase()
    const matchesSearch = !q || [d.customer_name,d.contract_number,d.postcode,d.address,d.salesperson_name,d.pipedrive_stage].some(v=>String(v||"").toLowerCase().includes(q))
    return matchesType && matchesSearch
  }),[rows,filter,search])
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE))
  const visible=filtered.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)
  const both=rows.filter(d=>!String(d.mpan||"").trim()&&!String(d.export_mpan||"").trim()).length
  const mpan=rows.filter(d=>!String(d.mpan||"").trim()).length
  const exportMpan=rows.filter(d=>!String(d.export_mpan||"").trim()).length

  return <section style={{padding:"24px 28px 40px",minHeight:"100%",background:"#f6f8fb",boxSizing:"border-box",color:"#17212b"}}>
    <div style={{maxWidth:1500,margin:"0 auto"}}>
      <div style={{background:"linear-gradient(110deg,#142f55,#245b91)",borderRadius:14,padding:"22px 25px",color:"#fff",display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,marginBottom:18}}>
        <div style={{display:"flex",alignItems:"center",gap:15}}>
          <div style={{width:46,height:46,borderRadius:12,background:"rgba(255,255,255,.13)",display:"grid",placeItems:"center"}}><Zap size={23}/></div>
          <div><div style={{fontSize:10,letterSpacing:".12em",fontWeight:800,opacity:.8}}>HOMESHIELD · WORK IN PROGRESS</div><h1 style={{margin:"4px 0",fontSize:25}}>Missing MPAN Details</h1><div style={{fontSize:12,opacity:.85}}>Solar deals where the import MPAN or export MPAN has not been recorded.</div></div>
        </div>
        <button onClick={load} disabled={loading} style={{height:38,border:"1px solid rgba(255,255,255,.35)",borderRadius:8,background:"rgba(255,255,255,.12)",color:"#fff",padding:"0 13px",display:"inline-flex",alignItems:"center",gap:7,cursor:"pointer",fontWeight:700,fontSize:11}}><RefreshCw size={14}/> Refresh</button>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(170px,1fr))",gap:12,marginBottom:16}}>
        {[["Deals missing either",rows.length],["Missing import MPAN",mpan],["Missing export MPAN",exportMpan],["Missing both",both]].map(([label,value])=><div key={label} style={{background:"#fff",border:"1px solid #e1e7ee",borderRadius:10,padding:"14px 16px"}}><div style={{fontSize:11,color:"#64748b"}}>{label}</div><div style={{fontSize:25,fontWeight:800,marginTop:5}}>{loading?"…":value.toLocaleString("en-GB")}</div></div>)}
      </div>
      <div style={{background:"#fff",border:"1px solid #e1e7ee",borderRadius:12,overflow:"hidden"}}>
        <div style={{padding:14,display:"flex",gap:10,flexWrap:"wrap",alignItems:"center",justifyContent:"space-between",borderBottom:"1px solid #e8edf2"}}>
          <div style={{position:"relative",flex:"1 1 280px",maxWidth:440}}><Search size={15} style={{position:"absolute",left:11,top:11,color:"#94a3b8"}}/><input value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} placeholder="Search customer, contract, postcode…" style={{width:"100%",boxSizing:"border-box",padding:"9px 10px 9px 34px",border:"1px solid #d9e1e9",borderRadius:8,fontSize:12}}/></div>
          <select value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}} style={{padding:"9px 11px",border:"1px solid #d9e1e9",borderRadius:8,fontSize:12,background:"#fff"}}>
            <option value="either">Missing either MPAN</option><option value="mpan">Missing import MPAN</option><option value="export">Missing export MPAN</option><option value="both">Missing both</option>
          </select>
        </div>
        {error&&<div style={{padding:14,color:"#b42318",fontSize:12,display:"flex",gap:8,alignItems:"center"}}><AlertCircle size={15}/>{error}</div>}
        {saveMessage&&<div style={{padding:"8px 14px",fontSize:11,color:saveMessage.includes("Unable")?"#b42318":"#166534"}}>{saveMessage}</div>}
        <div style={{padding:"10px 14px",fontSize:11,color:"#64748b"}}>{loading?"Loading solar deals…":`Showing ${filtered.length.toLocaleString("en-GB")} deals with missing MPAN details`}</div>
        <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:1280}}>
          <thead><tr>{["Sale date","Customer","Contract","Postcode","Stage","Salesperson","Import MPAN","Export MPAN","DNO provider","Net value"].map(h=><th key={h} style={{padding:"11px 12px",textAlign:"left",fontSize:10,color:"#64748b",textTransform:"uppercase",background:"#f8fafc",borderBottom:"1px solid #e8edf2",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
          <tbody>
            {loading&&rows.length===0?<tr><td colSpan={9} style={{padding:28,textAlign:"center",color:"#64748b",fontSize:12}}>Loading…</td></tr>:visible.length===0?<tr><td colSpan={9} style={{padding:28,textAlign:"center",color:"#64748b",fontSize:12}}>No solar deals match this filter.</td></tr>:visible.map(d=><tr key={d.id} onClick={()=>onSelectDeal?.(d)} style={{cursor:onSelectDeal?"pointer":"default"}} onMouseEnter={e=>e.currentTarget.style.background="#f8fafc"} onMouseLeave={e=>e.currentTarget.style.background="#fff"}>
              <td style={{padding:11,borderBottom:"1px solid #edf1f5",fontSize:11,whiteSpace:"nowrap"}}>{dateLabel(d.sale_date)}</td>
              <td style={{padding:11,borderBottom:"1px solid #edf1f5",fontSize:12,fontWeight:700}}>{d.customer_name||"—"}</td>
              <td style={{padding:11,borderBottom:"1px solid #edf1f5",fontSize:11}}>{d.contract_number||"—"}</td>
              <td style={{padding:11,borderBottom:"1px solid #edf1f5",fontSize:11}}>{d.postcode||"—"}</td>
              <td style={{padding:11,borderBottom:"1px solid #edf1f5",fontSize:11}}>{d.pipedrive_stage||"—"}</td>
              <td style={{padding:11,borderBottom:"1px solid #edf1f5",fontSize:11}}>{d.salesperson_name||"—"}</td>
              <td onClick={e=>e.stopPropagation()} style={{padding:7,borderBottom:"1px solid #edf1f5",fontSize:11}}>
                <input aria-label={`Import MPAN for ${d.customer_name || d.contract_number}`} defaultValue={d.mpan || ""} key={`${d.id}-mpan-${d.mpan || ""}`} onBlur={e=>{if(e.target.value.trim().replace(/\\s+/g,"") !== String(d.mpan || "")) saveMpan(d.id,"mpan",e.target.value)}} onKeyDown={e=>{if(e.key==="Enter") e.currentTarget.blur()}} placeholder="Enter import MPAN" disabled={!!saving[`${d.id}:mpan`]} style={{width:150,boxSizing:"border-box",padding:"7px 8px",border:"1px solid #d9e1e9",borderRadius:6,fontSize:11,color:"#17212b",background:saving[`${d.id}:mpan`]?"#f1f5f9":"#fff"}}/>
              </td>
              <td onClick={e=>e.stopPropagation()} style={{padding:7,borderBottom:"1px solid #edf1f5",fontSize:11}}>
                <input aria-label={`Export MPAN for ${d.customer_name || d.contract_number}`} defaultValue={d.export_mpan || ""} key={`${d.id}-export_mpan-${d.export_mpan || ""}`} onBlur={e=>{if(e.target.value.trim().replace(/\\s+/g,"") !== String(d.export_mpan || "")) saveMpan(d.id,"export_mpan",e.target.value)}} onKeyDown={e=>{if(e.key==="Enter") e.currentTarget.blur()}} placeholder="Enter export MPAN" disabled={!!saving[`${d.id}:export_mpan`]} style={{width:150,boxSizing:"border-box",padding:"7px 8px",border:"1px solid #d9e1e9",borderRadius:6,fontSize:11,color:"#17212b",background:saving[`${d.id}:export_mpan`]?"#f1f5f9":"#fff"}}/>
              </td>
              <td style={{padding:11,borderBottom:"1px solid #edf1f5",fontSize:11,minWidth:190}}>{dnoProviderFromMpan(d.mpan)}</td>
              <td style={{padding:11,borderBottom:"1px solid #edf1f5",fontSize:11,whiteSpace:"nowrap"}}>{money(d.net_value)}</td>
            </tr>)}
          </tbody>
        </table></div>
        <div style={{padding:12,display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,borderTop:"1px solid #edf1f5"}}><span style={{fontSize:11,color:"#64748b"}}>Page {page+1} of {pages} · {filtered.length.toLocaleString("en-GB")} deals</span><div style={{display:"flex",gap:8}}><button disabled={page===0} onClick={()=>setPage(p=>Math.max(0,p-1))} style={{padding:"7px 12px",border:"1px solid #d9e1e9",borderRadius:7,background:"#fff",fontSize:11}}>Previous</button><button disabled={page+1>=pages} onClick={()=>setPage(p=>Math.min(pages-1,p+1))} style={{padding:"7px 12px",border:"1px solid #d9e1e9",borderRadius:7,background:"#fff",fontSize:11}}>Next</button></div></div>
      </div>
    </div>
  </section>
}
