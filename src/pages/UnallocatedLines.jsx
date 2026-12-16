import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "../lib/supabase";
import DigitalPageHeader from "../components/DigitalPageHeader";

const money = (value, currency) => new Intl.NumberFormat("en-GB", { style: "currency", currency: currency || "GBP" }).format(Number(value || 0));
const excludedStatuses = ["DELETED", "VOIDED", "DRAFT"];

export default function UnallocatedLines() {
  const [lines, setLines] = useState([]);
  const [nominalCodes, setNominalCodes] = useState({});
  const [categoryCodes, setCategoryCodes] = useState({});
  const [categoryTabs, setCategoryTabs] = useState([]);
  const [activeCategory, setActiveCategory] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingLine, setSavingLine] = useState("");
  const [importType, setImportType] = useState("invoices");
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState(0);
  const [sortOrder, setSortOrder] = useState("newest");
  const pageSize = 50;
  const [totalRows, setTotalRows] = useState(0);

  useEffect(() => {
    let live = true;
    async function loadSetup() {
      setLoading(true);
      setError("");
      try {
        const { data: nominalRows, error: nominalError } = await supabase.from("xero_nominal_codes").select("code,name,category");
        if (nominalError) throw nominalError;
        const codes = {};
        const names = {};
        (nominalRows || []).forEach(row => {
          const category = String(row.category || "").trim();
          if (category && category !== "Uncategorised" && category !== "Fixed" && category.toLowerCase() !== "marketing") {
            (codes[category] ||= []).push(String(row.code));
          }
          names[String(row.code)] = row.name;
        });
        const tabs = [];
        for (const [category, accountCodes] of Object.entries(codes).sort((a,b) => a[0].localeCompare(b[0]))) {
          let count = 0;
          for (let i=0;i<accountCodes.length;i+=100) {
            const { count: part, error: countError } = await supabase.from("xero_document_lines")
              .select("id", { count: "exact", head: true })
              .in("account_code", accountCodes.slice(i,i+100))
              .is("deal_id", null).is("allocation_type", null);
            if (countError) throw countError;
            count += part || 0;
          }
          tabs.push({ name: category, count, codes: accountCodes });
        }
        if (!live) return;
        setNominalCodes(names);
        setCategoryCodes(codes);
        setCategoryTabs(tabs);
        setActiveCategory(current => current && tabs.some(t => t.name === current) ? current : (tabs[0]?.name || ""));
      } catch(e) {
        if(live) setError(e?.message || "Unable to load unallocated line categories.");
      } finally {
        if(live) setLoading(false);
      }
    }
    loadSetup();
    return () => { live=false; };
  }, [refresh]);

  useEffect(() => {
    let live = true;
    async function loadPage() {
      if (!activeCategory || !categoryCodes[activeCategory]) { setLines([]); setTotalRows(0); return; }
      setLoading(true);
      setError("");
      try {
        const codes = categoryCodes[activeCategory];
        const count = categoryTabs.find(tab => tab.name === activeCategory)?.count || 0;
        const {data: lineRows,error: lineError}=await supabase.rpc("get_unallocated_xero_lines_page",{
          p_account_codes: codes,
          p_offset: page*pageSize,
          p_limit: pageSize,
          p_sort: sortOrder
        });
        if(lineError) throw lineError;
        const rows=(lineRows||[]).map(line=>{
          const doc={
            id:line.document_id,
            document_type:line.document_type,
            document_number:line.document_number,
            reference:line.reference,
            status:line.status,
            contact_name:line.contact_name,
            document_date:line.document_date,
            currency_code:line.currency_code
          };
          const code=String(line.account_code||"");
          return {...line,doc,category:activeCategory,nominalName:nominalCodes[code]||code||"No nominal code"};
        });
        if(!live) return;
        setLines(rows);
        setTotalRows(count);
      } catch(e) {
        if(live) setError(e?.message || "Unable to load this page of unallocated lines.");
      } finally {
        if(live) setLoading(false);
      }
    }
    loadPage();
    return ()=>{live=false;};
  },[activeCategory,categoryCodes,categoryTabs,nominalCodes,page,refresh,sortOrder]);

  useEffect(() => { setPage(0); }, [activeCategory,search]);

  const visibleLines = lines.filter(line =>
    [line.doc.document_number,line.doc.contact_name,line.description,line.item_code,line.account_code,line.nominalName]
      .join(" ").toLowerCase().includes(search.toLowerCase())
  );

  async function importNext250() {
    const config = {
      invoices: { functionName: "xero-sync-sales-invoices", label: "invoices" },
      bills: { functionName: "xero-sync-supplier-bills", label: "supplier bills" },
      credit_notes: { functionName: "xero-sync-sales-credit-notes", label: "sales credit notes" },
      supplier_credit_notes: { functionName: "xero-sync-supplier-credit-notes", label: "supplier credit notes" },
      purchase_orders: { functionName: "xero-sync-purchase-orders", label: "purchase orders" }
    }[importType];
    setImporting(true);
    setError("");
    setImportResult(null);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke(config.functionName, { body: { action: "sync", batchSize: 250 } });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setImportResult({ ...data, label: config.label });
      setRefresh(value => value + 1);
    } catch (e) {
      setError(e?.message || `Unable to import the next 250 ${config.label} from Xero.`);
    } finally {
      setImporting(false);
    }
  }

  async function allocateAdvance(line) {
    setSavingLine(line.id);
    setError("");
    try {
      const { error: updateError } = await supabase.from("xero_document_lines")
        .update({ allocation_type: "advance", advance_allocated_at: new Date().toISOString() })
        .eq("id", line.id);
      if (updateError) throw updateError;
      setLines(current => current.map(item => item.id === line.id ? { ...item, allocation_type: "advance" } : item));
    } catch (e) {
      setError(e?.message || "Unable to allocate line to advance.");
    } finally {
      setSavingLine("");
    }
  }

  async function allocateStock(line) {
    setSavingLine(line.id);
    setError("");
    try {
      const { data: updatedLine, error: updateError } = await supabase.from("xero_document_lines")
        .update({ allocation_type: "stock", deal_id: null })
        .eq("id", line.id)
        .select("id,allocation_type")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!updatedLine) throw new Error("Supabase did not update this line. Check the row-level security policy or update permission.");
      setLines(current => current.filter(item => item.id !== line.id));
      setTotalRows(current => Math.max(0, current - 1));
      setCategoryTabs(current => current.map(tab => tab.name === activeCategory ? { ...tab, count: Math.max(0, tab.count - 1) } : tab));
    } catch (e) {
      setError(e?.message || "Unable to allocate line to stock.");
    } finally {
      setSavingLine("");
    }
  }

  async function allocateLine(lineId, dealId) {
    setSavingLine(lineId);
    setError("");
    try {
      const { data: updatedLine, error: updateError } = await supabase.from("xero_document_lines")
        .update({ deal_id: dealId || null })
        .eq("id", lineId)
        .select("id,deal_id")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!updatedLine) throw new Error("Supabase did not update this line. This is usually caused by a row-level security policy or missing update permission.");
      setLines(current => current.filter(line => line.id !== lineId));
    } catch (e) {
      setError(e?.message || "Unable to save line allocation.");
    } finally {
      setSavingLine("");
    }
  }

  return <section>
    <DigitalPageHeader title="Unallocated Lines" subtitle="All unallocated sales invoice, credit note and supplier bill lines, grouped by their nominal code category." />
    {error && <div style={{ margin: "12px 0", padding: 10, borderRadius: 7, background: "#fef3f2", color: "#b42318" }}>{error}</div>}
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", margin: "16px 0" }}>
      <div style={{ color: "#667085", fontSize: 13 }}>{totalRows.toLocaleString("en-GB")} unallocated lines in this tab</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search document, supplier or description" style={{ minWidth: 270, padding: "9px 11px", border: "1px solid #d0d5dd", borderRadius: 7 }} />
        <select value={sortOrder} onChange={e => {setSortOrder(e.target.value);setPage(0)}} aria-label="Sort unallocated lines" style={{ padding:"9px 11px",border:"1px solid #d0d5dd",borderRadius:7,background:"#fff",color:"#344054" }}>
          <option value="newest">Newest to oldest</option>
          <option value="value">Highest to lowest value</option>
        </select>
        <select value={importType} onChange={e => setImportType(e.target.value)} disabled={importing || loading} style={{ padding: "9px 11px", border: "1px solid #d0d5dd", borderRadius: 7, background: "#fff", color: "#344054" }}>
          <option value="invoices">Sales invoices</option>
          <option value="bills">Supplier bills</option>
          <option value="credit_notes">Sales credit notes</option>
          <option value="supplier_credit_notes">Supplier credit notes</option>
          <option value="purchase_orders">Purchase orders</option>
        </select>
        <button type="button" onClick={importNext250} disabled={importing || loading} style={{ padding: "9px 13px", border: 0, borderRadius: 7, background: "#13a06f", color: "#fff", fontWeight: 700, cursor: importing || loading ? "not-allowed" : "pointer", opacity: importing || loading ? 0.65 : 1 }}>{importing ? "Importing up to 250…" : "Import next 250"}</button>
        <button type="button" onClick={() => setRefresh(value => value + 1)} disabled={importing} style={{ padding: "8px 12px", border: "1px solid #d0d5dd", borderRadius: 7, background: "#fff", cursor: "pointer" }}>Refresh</button>
      </div>
    </div>
    {importResult && <div style={{ margin: "0 0 12px", fontSize: 12, color: "#667085" }}>{importResult.complete ? "Import complete" : "Batch imported"} · {importResult.imported || 0} {importResult.label} · {importResult.lineCount || 0} lines</div>}
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", borderBottom: "1px solid #e5e7eb", paddingBottom: 10, marginBottom: 14 }}>
      {categoryTabs.map(tab => <button key={tab.name} type="button" onClick={() => setActiveCategory(tab.name)} style={{ display: "inline-flex", alignItems: "center", gap: 9, padding: "8px 12px", border: activeCategory === tab.name ? "1px solid #bfdbfe" : "1px solid #e5e7eb", borderRadius: 8, background: activeCategory === tab.name ? "#eff6ff" : "#fff", color: activeCategory === tab.name ? "#1d4ed8" : "#344054", fontWeight: 650, cursor: "pointer" }}>
        <span>{tab.name}</span>
        <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 24, height: 22, padding: "0 7px", borderRadius: 999, background: "#dbeafe", color: "#1d4ed8", fontSize: 12, fontWeight: 700 }}>{tab.count}</span>
      </button>)}
    </div>
    <div style={{ overflowX: "auto", border: "1px solid #e5e7eb", borderRadius: 9, background: "#fff" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead><tr style={{ textAlign: "left", background: "#f8fafc", color: "#475467" }}>
          {["Type", "Document", "Customer / Supplier", "Date", "Description", "Nominal code", "Amount (ex VAT)", "Allocate to contract / stock"].map(label => <th key={label} style={{ padding: "11px 10px", whiteSpace: "nowrap", borderBottom: "1px solid #e5e7eb" }}>{label}</th>)}
        </tr></thead>
        <tbody>
          {loading ? <tr><td colSpan="8" style={{ padding: 24, textAlign: "center", color: "#667085" }}>Loading page…</td></tr>
            : visibleLines.length ? visibleLines.map(line => <tr key={line.id}>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", whiteSpace: "nowrap" }}>{line.doc.document_type === "ACCREC" ? "Sales invoice" : line.doc.document_type === "ACCRECCREDIT" ? "Credit note" : "Supplier bill"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", fontWeight: 650, whiteSpace: "nowrap" }}>{line.doc.document_number || line.doc.reference || "—"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2" }}>{line.doc.contact_name || "—"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", whiteSpace: "nowrap" }}>{line.doc.document_date || "—"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", minWidth: 180 }}>{line.description || line.item_code || "—"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", minWidth: 180 }}>{line.nominalName}{line.account_code ? ` (${line.account_code})` : ""}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", whiteSpace: "nowrap" }}>{money(line.doc.document_type === "ACCRECCREDIT" ? -Math.abs(Number(line.line_amount || 0)) : line.line_amount, line.doc.currency_code)}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", minWidth: 220 }}>
                <div style={{ display: "grid", gap: 7 }}>
                  {activeCategory.toLowerCase() === "sales" && line.doc.document_type === "ACCPAY" && <button type="button" disabled={savingLine === line.id} onClick={() => allocateAdvance(line)} style={{ width: "100%", padding: "9px 10px", border: "1px solid #93c5fd", borderRadius: 6, background: "#eff6ff", color: "#1d4ed8", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>{savingLine === line.id ? "Saving…" : "Allocate to advance"}</button>}
                  <button type="button" disabled={savingLine === line.id} onClick={() => allocateStock(line)} style={{ width: "100%", padding: "8px 10px", border: "1px solid #a7d7c2", borderRadius: 6, background: "#ecfdf3", color: "#067647", fontWeight: 700, cursor: savingLine === line.id ? "not-allowed" : "pointer", whiteSpace: "nowrap" }}>{savingLine === line.id ? "Saving…" : "Allocate to stock"}</button>
                  <ContractDealSearch selectedDealId={line.deal_id} disabled={savingLine === line.id} onSelect={dealId => allocateLine(line.id, dealId)} />
                </div>
              </td>
            </tr>) : <tr><td colSpan="8" style={{ padding: 24, textAlign: "center", color: "#667085" }}>{loading ? "Loading…" : "No unallocated lines in this category."}</td></tr>}
        </tbody>
      </table>
    </div>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 12, flexWrap: "wrap", color: "#667085", fontSize: 13 }}>
      <span>Showing {totalRows ? page*pageSize+1 : 0}–{Math.min((page+1)*pageSize,totalRows)} of {totalRows.toLocaleString("en-GB")}</span>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" disabled={page===0 || loading} onClick={()=>setPage(p=>Math.max(0,p-1))} style={{ padding:"8px 13px",border:"1px solid #d0d5dd",borderRadius:7,background:"#fff" }}>Previous</button>
        <button type="button" disabled={(page+1)*pageSize>=totalRows || loading} onClick={()=>setPage(p=>p+1)} style={{ padding:"8px 13px",border:"1px solid #d0d5dd",borderRadius:7,background:"#fff" }}>Next</button>
      </div>
    </div>
  </section>;
}

function ContractDealSearch({ selectedDealId, disabled, onSelect }) {
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState([]);
  const [selected, setSelected] = React.useState(null);
  const [open, setOpen] = React.useState(false);
  const [searching, setSearching] = React.useState(false);
  const [popupStyle, setPopupStyle] = React.useState({});
  const inputRef = React.useRef(null);

  React.useEffect(() => {
    let live = true;
    const term = query.trim();
    if (!open || term.length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const safe = term.replace(/[,%()]/g, " ").trim();
        const { data, error } = await supabase.from("deals")
          .select("id,contract_number,customer_name,postcode")
          .or("contract_number.ilike.%"+safe+"%,customer_name.ilike.%"+safe+"%,postcode.ilike.%"+safe+"%")
          .order("sale_date", { ascending: false }).limit(30);
        if (error) throw error;
        if (live) setResults(data || []);
      } catch (error) { if (live) setResults([]); }
      finally { if (live) setSearching(false); }
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [query, open]);

  const label = deal => [deal.contract_number || "No contract", deal.customer_name || "Unknown customer", deal.postcode || ""].filter(Boolean).join(" · ");

  React.useEffect(() => {
    if (!open || !query.trim() || !inputRef.current) return;
    const updatePosition = () => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const maxHeight = Math.min(230, window.innerHeight - 24);
      const roomBelow = window.innerHeight - rect.bottom;
      const placeAbove = roomBelow < Math.min(230, 180) && rect.top > roomBelow;
      setPopupStyle({ position: "fixed", zIndex: 99999, left: Math.max(8, rect.left), width: rect.width, maxHeight, ...(placeAbove ? { bottom: window.innerHeight - rect.top + 5 } : { top: rect.bottom + 5 }) });
    };
    updatePosition(); window.addEventListener("resize", updatePosition); window.addEventListener("scroll", updatePosition, true);
    return () => { window.removeEventListener("resize", updatePosition); window.removeEventListener("scroll", updatePosition, true); };
  }, [open, query]);

  const popup = open && query.trim() ? createPortal(
    <div style={{ ...popupStyle, overflowY: "auto", background: "#fff", border: "1px solid #d0d5dd", borderRadius: 7, boxShadow: "0 8px 20px rgba(16,24,40,.18)" }}>
      {searching ? <div style={{ padding: 10, fontSize: 12, color: "#667085" }}>Searching contracts…</div>
        : results.length ? results.map(deal => <button key={deal.id} type="button" onClick={() => { setSelected(deal); onSelect(deal.id); setQuery(""); setOpen(false); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 10px", border: 0, borderBottom: "1px solid #f0f1f3", background: "#fff", cursor: "pointer", fontSize: 12 }}><strong>{deal.contract_number || "No contract"}</strong><div>{deal.customer_name || "Unknown customer"} · {deal.postcode || "No postcode"}</div></button>)
        : <div style={{ padding: 10, fontSize: 12, color: "#667085" }}>No matching contracts found.</div>}
      <button type="button" onClick={() => { setOpen(false); setQuery(""); }} style={{ width: "100%", padding: 7, border: 0, background: "#f8fafc", fontSize: 11, cursor: "pointer" }}>Close</button>
    </div>, document.body) : null;

  return <div style={{ position: "relative", width: "100%" }}>
    <input ref={inputRef} value={query} disabled={disabled} onFocus={() => setOpen(true)} onChange={e => { setQuery(e.target.value); setOpen(true); }} placeholder={selectedDealId ? (selected ? label(selected) : "Contract allocated — search to change") : "Search name, postcode or contract number"} style={{ width: "100%", padding: "8px 9px", border: "1px solid #d0d5dd", borderRadius: 6, boxSizing: "border-box", fontSize: 12 }} />
    {selectedDealId && <button type="button" disabled={disabled} onClick={() => { onSelect(""); setSelected(null); setQuery(""); setOpen(false); }} style={{ marginTop: 4, border: 0, background: "transparent", color: "#b42318", fontSize: 11, cursor: "pointer", padding: 0 }}>Remove allocation</button>}
    {popup}
  </div>;
}
