import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import DigitalPageHeader from "../components/DigitalPageHeader";

const money = value => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(Number(value || 0));

export default function Plastics() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [jobs, setJobs] = useState([]);
  const [jobLines, setJobLines] = useState([]);
  const [stockLines, setStockLines] = useState([]);
  const [unallocatedLines, setUnallocatedLines] = useState([]);

  useEffect(() => {
    let live = true;
    async function load() {
      setLoading(true); setError("");
      try {
        const { data: dealRows, error: dealError } = await supabase
          .from("deals").select('id,contract_number,customer_name,postcode,sale_date,product,window_count,door_count,"sp/tl_count","fd/pd_count",velux_count')
          .gte("sale_date", "2026-01-01").lt("sale_date", "2027-01-01")
          .ilike("product", "Windows");
        if (dealError) throw dealError;
        const windowJobs = dealRows || [];
        const ids = windowJobs.map(row => row.id);
        let allocated = [];
        for (let i=0;i<ids.length;i+=200) {
          const batch = ids.slice(i,i+200);
          if (!batch.length) continue;
          const { data, error: lineError } = await supabase.from("xero_document_lines")
            .select("id,deal_id,line_amount,account_code,allocation_type,document:xero_documents!inner(document_type,document_number,contact_name,document_date,status,currency_code)")
            .in("deal_id", batch).eq("account_code", "5001")
            .not("document.status", "in", '("DELETED","VOIDED","DRAFT")');
          if (lineError) throw lineError;
          allocated.push(...(data || []));
        }
        const { data: stock, error: stockError } = await supabase.from("xero_document_lines")
          .select("id,line_amount,account_code,allocation_type,allocated_at,document:xero_documents!inner(document_type,document_number,contact_name,document_date,status,currency_code)")
          .eq("account_code", "5001").eq("allocation_type", "stock")
          .gte("allocated_at", "2026-01-01T00:00:00Z").lt("allocated_at", "2027-01-01T00:00:00Z")
          .not("document.status", "in", '("DELETED","VOIDED","DRAFT")');
        if (stockError) throw stockError;
        let unallocated = [];
        let unallocatedFrom = 0;
        const pageSize = 1000;
        while (true) {
          const { data, error: unallocatedError } = await supabase.from("xero_document_lines")
            .select("id,line_amount,document_id,document:xero_documents!inner(document_type,status)")
            .eq("account_code", "5001").is("deal_id", null).is("allocation_type", null)
            .eq("document.document_type", "ACCPAY")
            .not("document.status", "in", '("DELETED","VOIDED","DRAFT")')
            .range(unallocatedFrom, unallocatedFrom + pageSize - 1);
          if (unallocatedError) throw unallocatedError;
          const batch = data || [];
          unallocated.push(...batch);
          if (batch.length < pageSize) break;
          unallocatedFrom += pageSize;
        }
        if (!live) return;
        setJobs(windowJobs); setJobLines(allocated); setStockLines(stock || []); setUnallocatedLines(unallocated);
      } catch (e) { if (live) setError(e?.message || "Unable to load plastics reporting."); }
      finally { if (live) setLoading(false); }
    }
    load();
    return () => { live = false; };
  }, []);

  const stats = useMemo(() => {
    const count = jobs.length;
    const withInvoice = new Set(jobLines.map(line => line.deal_id)).size;
    const jobSpend = jobLines.reduce((sum,line) => sum + Number(line.line_amount || 0),0);
    const stockSpend = stockLines.reduce((sum,line) => sum + Number(line.line_amount || 0),0);
    const unallocatedSpend = unallocatedLines.reduce((sum,line) => sum + Number(line.line_amount || 0),0);
    const unallocatedInvoiceCount = new Set(unallocatedLines.map(line => line.document_id)).size;
    const total = jobSpend + stockSpend;
    return {
      count, withInvoice, withoutInvoice: Math.max(0,count-withInvoice),
      jobSpend, stockSpend, total, unallocatedSpend, unallocatedInvoiceCount, unallocatedLineCount: unallocatedLines.length,
      stockPerJob: count ? stockSpend/count : 0,
      totalPerJob: count ? total/count : 0
    };
  }, [jobs,jobLines,stockLines,unallocatedLines]);

  const jobInvoiceRows = useMemo(() => {
    const byDeal = new Map();
    for (const line of jobLines) {
      const deal = line.deal_id;
      if (!byDeal.has(deal)) byDeal.set(deal, { spend: 0, invoiceNumbers: new Set() });
      const row = byDeal.get(deal);
      row.spend += Number(line.line_amount || 0);
      if (line.document?.document_number) row.invoiceNumbers.add(line.document.document_number);
    }
    return jobs
      .filter(job => byDeal.has(job.id))
      .map(job => {
        const allocation = byDeal.get(job.id);
        const frameCount =
          Number(job.window_count || 0) +
          Number(job.door_count || 0) +
          Number(job["sp/tl_count"] || 0) +
          Number(job["fd/pd_count"] || 0) +
          Number(job.velux_count || 0);
        return {
          ...job,
          plasticSpend: allocation.spend,
          invoiceCount: allocation.invoiceNumbers.size,
          frameCount,
          spendPerFrame: frameCount > 0 ? allocation.spend / frameCount : null
        };
      })
      .sort((a,b) => {
        if (a.spendPerFrame === null && b.spendPerFrame === null) return 0;
        if (a.spendPerFrame === null) return 1;
        if (b.spendPerFrame === null) return -1;
        return b.spendPerFrame - a.spendPerFrame;
      });
  }, [jobs, jobLines]);

  const jobsWithFrames = jobInvoiceRows.filter(job => job.frameCount > 0);
  const frameTotals = jobsWithFrames.reduce((totals, job) => ({
    windows: totals.windows + Number(job.window_count || 0),
    doors: totals.doors + Number(job.door_count || 0),
    sptl: totals.sptl + Number(job["sp/tl_count"] || 0),
    fdpd: totals.fdpd + Number(job["fd/pd_count"] || 0),
    velux: totals.velux + Number(job.velux_count || 0),
    frames: totals.frames + job.frameCount,
    spend: totals.spend + job.plasticSpend,
    invoices: totals.invoices + job.invoiceCount
  }), {windows:0,doors:0,sptl:0,fdpd:0,velux:0,frames:0,spend:0,invoices:0});
  const fmt = value => money(value);
  const panel = { background:"#fff", border:"1px solid #e4e7ec", borderRadius:12, padding:"18px 20px", minWidth:0 };
  const labelStyle = { fontSize:12, color:"#667085", fontWeight:650, lineHeight:1.4 };
  const valueStyle = { fontSize:28, color:"#101828", fontWeight:750, letterSpacing:"-0.6px", lineHeight:1.2, marginTop:10, fontVariantNumeric:"tabular-nums" };
  const noteStyle = { fontSize:12, color:"#667085", lineHeight:1.45, marginTop:7 };

  return <section style={{padding:"24px 28px 32px",maxWidth:1500,margin:"0 auto"}}>
    <DigitalPageHeader title="Plastics" subtitle="Plastic invoice allocation and stock spend · Window jobs sold 1 January–31 December 2026" />
    {error && <div style={{margin:"14px 0",padding:14,borderRadius:8,background:"#fef3f2",color:"#b42318"}}>{error}</div>}
    {loading ? <div style={{padding:30,color:"#667085"}}>Loading plastics report…</div> : <>
      <div style={{marginTop:22,marginBottom:10,display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
        <div style={{fontSize:16,fontWeight:750,color:"#101828"}}>Job coverage</div>
        <div style={{fontSize:12,color:"#667085"}}>2026 window sales</div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:12}}>
        <div style={panel}>
          <div style={labelStyle}>Window jobs sold</div>
          <div style={valueStyle}>{stats.count.toLocaleString("en-GB")}</div>
          <div style={noteStyle}>Jobs sold during 2026</div>
        </div>
        <div style={panel}>
          <div style={labelStyle}>Jobs with plastic invoices</div>
          <div style={valueStyle}>{stats.withInvoice.toLocaleString("en-GB")}</div>
          <div style={noteStyle}>{stats.count ? (stats.withInvoice/stats.count*100).toFixed(1) : "0.0"}% of 2026 window jobs</div>
        </div>
        <div style={panel}>
          <div style={labelStyle}>Jobs without plastic invoices</div>
          <div style={valueStyle}>{stats.withoutInvoice.toLocaleString("en-GB")}</div>
          <div style={noteStyle}>No plastic invoice currently allocated</div>
        </div>
      </div>

      <div style={{marginTop:26,marginBottom:10,display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
        <div style={{fontSize:16,fontWeight:750,color:"#101828"}}>Plastic spend</div>
        <div style={{fontSize:12,color:"#667085"}}>Nominal code 5001 · GBP</div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(230px,1fr))",gap:12}}>
        <div style={panel}>
          <div style={labelStyle}>Allocated to window jobs</div>
          <div style={valueStyle}>{fmt(stats.jobSpend)}</div>
          <div style={noteStyle}>Plastic invoice costs linked to 2026 window jobs</div>
        </div>
        <div style={panel}>
          <div style={labelStyle}>Allocated to general stock in 2026</div>
          <div style={valueStyle}>{fmt(stats.stockSpend)}</div>
          <div style={noteStyle}>{fmt(stats.stockPerJob)} per 2026 window job</div>
        </div>
        <div style={panel}>
          <div style={labelStyle}>Unallocated plastic invoices</div>
          <div style={valueStyle}>{fmt(stats.unallocatedSpend)}</div>
          <div style={noteStyle}>{stats.unallocatedInvoiceCount.toLocaleString("en-GB")} invoices · {stats.unallocatedLineCount.toLocaleString("en-GB")} lines awaiting allocation · all dates</div>
        </div>
        <div style={{...panel,border:"1px solid #b8c9dc",background:"#f8fafc"}}>
          <div style={labelStyle}>Total allocated plastics spend</div>
          <div style={valueStyle}>{fmt(stats.total)}</div>
          <div style={noteStyle}>{fmt(stats.totalPerJob)} per 2026 window job · job allocations + 2026 stock allocations</div>
        </div>
      </div>
      <div style={{marginTop:26,marginBottom:10,display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
        <div style={{fontSize:16,fontWeight:750,color:"#101828"}}>Window jobs with plastic invoices</div>
        <div style={{fontSize:12,color:"#667085"}}>{jobInvoiceRows.length.toLocaleString("en-GB")} jobs · sorted by plastic spend</div>
      </div>
      <div style={{background:"#fff",border:"1px solid #e4e7ec",borderRadius:12,overflow:"hidden"}}>
        <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead><tr style={{background:"#f8fafc",color:"#475467",textAlign:"left"}}>
              {["Contract / Customer","Postcode","Windows","Doors","SP/TL","FD/PD","Velux","Plastic spend","Total frames","Spend per frame","Invoices"].map(label=><th key={label} style={{padding:"12px 14px",fontWeight:700,whiteSpace:"nowrap",borderBottom:"1px solid #eaecf0"}}>{label}</th>)}
            </tr></thead>
            <tbody>
              <tr style={{background:"#f0f4f8",fontWeight:750,borderBottom:"2px solid #d0d5dd"}}>
                <td colSpan={2} style={{padding:"12px 14px"}}>Totals (jobs with frames only)</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{frameTotals.windows.toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{frameTotals.doors.toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{frameTotals.sptl.toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{frameTotals.fdpd.toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{frameTotals.velux.toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",whiteSpace:"nowrap"}}>{fmt(frameTotals.spend)}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{frameTotals.frames.toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",whiteSpace:"nowrap"}}>{frameTotals.frames ? fmt(frameTotals.spend/frameTotals.frames) : "—"}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{frameTotals.invoices}</td>
              </tr>
              {jobInvoiceRows.map(job=><tr key={job.id} style={{borderBottom:"1px solid #f0f1f3"}}>
                <td style={{padding:"12px 14px",minWidth:220}}><div style={{fontWeight:700,color:"#101828"}}>{job.customer_name || "Unnamed customer"}</div><div style={{fontSize:11,color:"#667085",marginTop:3}}>{job.contract_number || "No contract"}</div></td>
                <td style={{padding:"12px 14px",whiteSpace:"nowrap"}}>{job.postcode || "—"}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{Number(job.window_count || 0).toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{Number(job.door_count || 0).toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{Number(job["sp/tl_count"] || 0).toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{Number(job["fd/pd_count"] || 0).toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{Number(job.velux_count || 0).toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",fontWeight:700,fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{fmt(job.plasticSpend)}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{job.frameCount.toLocaleString("en-GB")}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{job.spendPerFrame === null ? "—" : fmt(job.spendPerFrame)}</td>
                <td style={{padding:"12px 14px",fontVariantNumeric:"tabular-nums"}}>{job.invoiceCount}</td>
              </tr>)}
              {!jobInvoiceRows.length && <tr><td colSpan={11} style={{padding:24,textAlign:"center",color:"#667085"}}>No 2026 window jobs with plastic invoices allocated.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div style={{marginTop:20,padding:"14px 16px",borderRadius:9,background:"#f8fafc",border:"1px solid #eaecf0",fontSize:11,color:"#667085",lineHeight:1.6}}>
        <strong style={{color:"#475467"}}>How to read this report:</strong> Job coverage is based on window jobs sold in 2026. Job spend includes plastic invoice lines allocated to those jobs. Stock spend is based on the date stock was allocated. Unallocated invoices include all dates and only ACCPAY documents with no deal or allocation type. Total allocated spend excludes unallocated invoices. Draft, deleted and voided Xero documents are excluded.
      </div>
    </>}
  </section>;
}
