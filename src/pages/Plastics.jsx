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
          .from("deals").select("id,contract_number,customer_name,postcode,sale_date,product")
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

  const fmt = value => money(value);
  const cards = [
    ["Window jobs sold in 2026", stats.count, "jobs"],
    ["Jobs with plastic invoices allocated", stats.withInvoice, "jobs"],
    ["Plastic invoice allocation to jobs", fmt(stats.jobSpend), "allocated to specific jobs"],
    ["Jobs without plastic invoices", stats.withoutInvoice, "jobs"],
    ["Unallocated plastic invoices", stats.unallocatedInvoiceCount, stats.unallocatedLineCount + " invoice lines · " + fmt(stats.unallocatedSpend)],
    ["Plastic stock allocated in 2026", fmt(stats.stockSpend), fmt(stats.stockPerJob)+" per window job"],
    ["Total plastics spend", fmt(stats.total), fmt(stats.totalPerJob)+" per window job"]
  ];

  return <section style={{padding:"24px 28px",maxWidth:1500,margin:"0 auto"}}>
    <DigitalPageHeader title="Plastics" subtitle="Plastic invoice allocation and stock spend · Window jobs sold 1 January–31 December 2026" />
    {error && <div style={{margin:"12px 0",padding:12,borderRadius:8,background:"#fef3f2",color:"#b42318"}}>{error}</div>}
    {loading ? <div style={{padding:30,color:"#667085"}}>Loading plastics report…</div> : <>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:14,marginTop:18}}>
        {cards.map(([label,value,note])=><div key={label} style={{background:"#fff",border:"1px solid #e5e7eb",borderRadius:10,padding:18}}>
          <div style={{fontSize:12,color:"#667085",fontWeight:650}}>{label}</div>
          <div style={{fontSize:27,fontWeight:750,color:"#101828",marginTop:9}}>{value}</div>
          <div style={{fontSize:12,color:"#667085",marginTop:5}}>{note}</div>
        </div>)}
      </div>
      <div style={{marginTop:18,background:"#fff",border:"1px solid #e5e7eb",borderRadius:10,padding:18}}>
        <div style={{fontSize:15,fontWeight:700,color:"#101828"}}>Spend breakdown</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:16,marginTop:14}}>
          <div><div style={{fontSize:12,color:"#667085"}}>Allocated to window jobs</div><strong style={{fontSize:21}}>{fmt(stats.jobSpend)}</strong></div>
          <div><div style={{fontSize:12,color:"#667085"}}>Allocated to general stock in 2026</div><strong style={{fontSize:21}}>{fmt(stats.stockSpend)}</strong><div style={{fontSize:12,color:"#667085"}}>{fmt(stats.stockPerJob)} per window job</div></div>
          <div><div style={{fontSize:12,color:"#667085"}}>Unallocated plastic invoices</div><strong style={{fontSize:21}}>{fmt(stats.unallocatedSpend)}</strong><div style={{fontSize:12,color:"#667085"}}>{stats.unallocatedInvoiceCount} invoices · awaiting allocation</div></div>\n          <div><div style={{fontSize:12,color:"#667085"}}>Total plastics spend</div><strong style={{fontSize:21}}>{fmt(stats.total)}</strong><div style={{fontSize:12,color:"#667085"}}>{fmt(stats.totalPerJob)} per window job</div></div>
        </div>
      </div>
      <div style={{marginTop:12,fontSize:11,color:"#98a2b3"}}>Plastic costs use Xero nominal code 5001 (Plastics). Stock spend is grouped by the date the stock allocation was made. Job allocations are matched to 2026 window jobs. Unallocated invoice totals include all dates and count only ACCPAY invoices with no deal or allocation type. Draft, deleted and voided Xero documents are excluded.</div>
    </>}
  </section>;
}
