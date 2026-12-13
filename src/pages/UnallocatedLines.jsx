import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "../lib/supabase";
import DigitalPageHeader from "../components/DigitalPageHeader";

const money = (value, currency) => new Intl.NumberFormat("en-GB", { style: "currency", currency: currency || "GBP" }).format(Number(value || 0));
const excludedStatuses = ["DELETED", "VOIDED", "DRAFT"];

export default function UnallocatedLines() {
  const [documents, setDocuments] = useState([]);
  const [lines, setLines] = useState([]);
  const [deals, setDeals] = useState([]);
  const [nominalCodes, setNominalCodes] = useState({});
  const [nominalCategories, setNominalCategories] = useState({});
  const [activeCategory, setActiveCategory] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingLine, setSavingLine] = useState("");
  const [advanceLine, setAdvanceLine] = useState(null);
  const [advanceSalesperson, setAdvanceSalesperson] = useState("");
  const [importType, setImportType] = useState("invoices");
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let live = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const pageSize = 1000;
        const allDocs = [];
        for (let offset = 0; ; offset += pageSize) {
          const { data, error: queryError } = await supabase.from("xero_documents")
            .select("id,document_type,document_number,reference,status,contact_name,document_date,currency_code")
            .in("document_type", ["ACCREC", "ACCRECCREDIT", "ACCPAY"])
            .order("document_date", { ascending: false })
            .range(offset, offset + pageSize - 1);
          if (queryError) throw queryError;
          allDocs.push(...(data || []));
          if (!data || data.length < pageSize) break;
        }
        const activeDocs = allDocs.filter(doc => !excludedStatuses.includes(String(doc.status || "").toUpperCase()));
        const allLines = [];
        const ids = activeDocs.map(doc => doc.id);
        for (let i = 0; i < ids.length; i += 100) {
          const { data, error: lineError } = await supabase.from("xero_document_lines")
            .select("id,document_id,deal_id,allocation_type,advance_salesperson,advance_branch,description,item_code,quantity,unit_amount,line_amount,account_code")
            .in("document_id", ids.slice(i, i + 100));
          if (lineError) throw lineError;
          allLines.push(...(data || []));
        }
        const allDeals = [];
        for (let offset = 0; ; offset += pageSize) {
          const { data, error: dealError } = await supabase.from("deals")
            .select("id,contract_number,customer_name,postcode,salesperson,branch")
            .order("sale_date", { ascending: false })
            .range(offset, offset + pageSize - 1);
          if (dealError) throw dealError;
          allDeals.push(...(data || []));
          if (!data || data.length < pageSize) break;
        }
        const { data: nominalRows, error: nominalError } = await supabase.from("xero_nominal_codes").select("code,name,category");
        if (nominalError) throw nominalError;
        if (!live) return;
        setDocuments(activeDocs);
        setLines(allLines);
        setDeals(allDeals);
        setNominalCodes(Object.fromEntries((nominalRows || []).map(row => [String(row.code), row.name])));
        setNominalCategories(Object.fromEntries((nominalRows || []).map(row => [String(row.code), String(row.category || "").trim()])));
      } catch (e) {
        if (live) setError(e?.message || "Unable to load unallocated lines.");
      } finally {
        if (live) setLoading(false);
      }
    }
    load();
    return () => { live = false; };
  }, [refresh]);

  const docMap = useMemo(() => new Map(documents.map(doc => [doc.id, doc])), [documents]);
  const unallocatedLines = useMemo(() => lines
    .filter(line => !line.deal_id && !line.allocation_type && docMap.has(line.document_id))
    .map(line => {
      const doc = docMap.get(line.document_id);
      const code = String(line.account_code || "");
      const category = nominalCategories[code] || "Uncategorised";
      return { ...line, doc, category, nominalName: nominalCodes[code] || (code ? code : "No nominal code") };
    })
    .sort((a, b) => String(b.doc.document_date || "").localeCompare(String(a.doc.document_date || ""))),
  [lines, docMap, nominalCategories, nominalCodes]);

  const categorisedLines = useMemo(() => unallocatedLines.filter(line => line.category !== "Uncategorised" && line.category !== "Fixed"), [unallocatedLines]);

  const categoryTabs = useMemo(() => {
    const counts = new Map();
    categorisedLines.forEach(line => counts.set(line.category, (counts.get(line.category) || 0) + 1));
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [categorisedLines]);

  useEffect(() => {
    if (!categoryTabs.length) { setActiveCategory(""); return; }
    if (!categoryTabs.some(tab => tab.name === activeCategory)) setActiveCategory(categoryTabs[0].name);
  }, [categoryTabs, activeCategory]);

  const visibleLines = categorisedLines.filter(line => line.category === activeCategory &&
    [line.doc.document_number, line.doc.contact_name, line.description, line.item_code, line.account_code, line.nominalName]
      .join(" ").toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => Number(b.line_amount || 0) - Number(a.line_amount || 0));

  async function importNext250() {
    const config = {
      invoices: { functionName: "xero-sync-sales-invoices", label: "invoices" },
      bills: { functionName: "xero-sync-supplier-bills", label: "supplier bills" },
      credit_notes: { functionName: "xero-sync-sales-credit-notes", label: "credit notes" },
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

  async function allocateAdvance() {
    if (!advanceLine || !advanceSalesperson) return;
    const branches = [...new Set(deals.filter(deal => deal.salesperson === advanceSalesperson).map(deal => String(deal.branch || "").trim()).filter(Boolean))];
    const branch = branches.length === 1 ? branches[0] : "";
    setSavingLine(advanceLine.id);
    setError("");
    try {
      const { error: updateError } = await supabase.from("xero_document_lines")
        .update({ allocation_type: "advance", advance_salesperson: advanceSalesperson, advance_branch: branch || null, advance_allocated_at: new Date().toISOString() })
        .eq("id", advanceLine.id);
      if (updateError) throw updateError;
      setLines(current => current.map(line => line.id === advanceLine.id ? { ...line, allocation_type: "advance", advance_salesperson: advanceSalesperson, advance_branch: branch || null } : line));
      setAdvanceLine(null);
      setAdvanceSalesperson("");
    } catch (e) {
      setError(e?.message || "Unable to allocate line to advance.");
    } finally {
      setSavingLine("");
    }
  }

  async function allocateLine(lineId, dealId) {
    setSavingLine(lineId);
    setError("");
    try {
      const { error: updateError } = await supabase.from("xero_document_lines")
        .update({ deal_id: dealId || null }).eq("id", lineId);
      if (updateError) throw updateError;
      setLines(current => current.map(line => line.id === lineId ? { ...line, deal_id: dealId || null } : line));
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
      <div style={{ color: "#667085", fontSize: 13 }}>{categorisedLines.length.toLocaleString("en-GB")} categorised unallocated lines</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search document, supplier or description" style={{ minWidth: 270, padding: "9px 11px", border: "1px solid #d0d5dd", borderRadius: 7 }} />
        <select value={importType} onChange={e => setImportType(e.target.value)} disabled={importing || loading} style={{ padding: "9px 11px", border: "1px solid #d0d5dd", borderRadius: 7, background: "#fff", color: "#344054" }}>
          <option value="invoices">Sales invoices</option>
          <option value="bills">Supplier bills</option>
          <option value="credit_notes">Credit notes</option>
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
          {["Type", "Document", "Customer / Supplier", "Date", "Description", "Nominal code", "Amount (ex VAT)", "Allocate to contract"].map(label => <th key={label} style={{ padding: "11px 10px", whiteSpace: "nowrap", borderBottom: "1px solid #e5e7eb" }}>{label}</th>)}
        </tr></thead>
        <tbody>
          {loading ? <tr><td colSpan="8" style={{ padding: 24, textAlign: "center", color: "#667085" }}>Loading unallocated lines…</td></tr>
            : visibleLines.length ? visibleLines.map(line => <tr key={line.id}>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", whiteSpace: "nowrap" }}>{line.doc.document_type === "ACCREC" ? "Sales invoice" : line.doc.document_type === "ACCRECCREDIT" ? "Credit note" : "Supplier bill"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", fontWeight: 650, whiteSpace: "nowrap" }}>{line.doc.document_number || line.doc.reference || "—"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2" }}>{line.doc.contact_name || "—"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", whiteSpace: "nowrap" }}>{line.doc.document_date || "—"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", minWidth: 180 }}>{line.description || line.item_code || "—"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", minWidth: 180 }}>{line.nominalName}{line.account_code ? ` (${line.account_code})` : ""}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", whiteSpace: "nowrap" }}>{money(line.doc.document_type === "ACCRECCREDIT" ? -Math.abs(Number(line.line_amount || 0)) : line.line_amount, line.doc.currency_code)}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #eef0f2", minWidth: 280 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <ContractDealSearch deals={deals} selectedDealId={line.deal_id} disabled={savingLine === line.id} onSelect={dealId => allocateLine(line.id, dealId)} />
                  {line.doc.document_type === "ACCPAY" && line.category.toLowerCase().includes("sales") && <button type="button" disabled={savingLine === line.id} onClick={() => { setAdvanceLine(line); setAdvanceSalesperson(""); }} style={{ flexShrink: 0, padding: "8px 10px", border: "1px solid #bfdbfe", borderRadius: 6, background: "#eff6ff", color: "#1d4ed8", fontWeight: 650, cursor: "pointer", whiteSpace: "nowrap" }}>Allocate to advance</button>}
                </div>
              </td>
            </tr>) : <tr><td colSpan="8" style={{ padding: 24, textAlign: "center", color: "#667085" }}>{loading ? "Loading…" : "No unallocated lines in this category."}</td></tr>}
        </tbody>
      </table>
    </div>
    {advanceLine && <div style={{ position: "fixed", inset: 0, zIndex: 100000, background: "rgba(16,24,40,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ width: "min(440px,100%)", background: "#fff", borderRadius: 12, padding: 20, boxShadow: "0 16px 40px rgba(16,24,40,.22)" }}>
        <h3 style={{ margin: "0 0 8px", color: "#263645" }}>Allocate Comms Advance</h3>
        <p style={{ margin: "0 0 14px", color: "#667085", fontSize: 13 }}>{advanceLine.doc.contact_name || "Supplier"} · {money(advanceLine.line_amount, advanceLine.doc.currency_code)}</p>
        <label style={{ display: "grid", gap: 6, color: "#475467", fontSize: 12, fontWeight: 650 }}>Salesperson
          <select value={advanceSalesperson} onChange={e => setAdvanceSalesperson(e.target.value)} style={{ padding: 10, border: "1px solid #d0d5dd", borderRadius: 7, background: "#fff" }}>
            <option value="">Select salesperson</option>
            {[...new Set(deals.map(deal => String(deal.salesperson || "").trim()).filter(Boolean))].sort((a,b) => a.localeCompare(b)).map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button type="button" onClick={() => { setAdvanceLine(null); setAdvanceSalesperson(""); }} style={{ padding: "9px 13px", border: "1px solid #d0d5dd", borderRadius: 7, background: "#fff", cursor: "pointer" }}>Cancel</button>
          <button type="button" disabled={!advanceSalesperson || savingLine === advanceLine.id} onClick={allocateAdvance} style={{ padding: "9px 13px", border: 0, borderRadius: 7, background: "#1570ef", color: "#fff", fontWeight: 700, cursor: "pointer", opacity: !advanceSalesperson ? .5 : 1 }}>{savingLine === advanceLine.id ? "Saving…" : "Confirm advance"}</button>
        </div>
      </div>
    </div>}
  </section>;
}

function ContractDealSearch({ deals, selectedDealId, disabled, onSelect }) {
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [popupStyle, setPopupStyle] = React.useState({});
  const inputRef = React.useRef(null);
  const selected = deals.find(deal => deal.id === selectedDealId);
  const label = deal => [deal.contract_number || "No contract", deal.customer_name || "Unknown customer", deal.postcode || ""].filter(Boolean).join(" · ");
  const results = query.trim() ? deals.filter(deal => [deal.customer_name, deal.postcode, deal.contract_number].some(value => String(value || "").toLowerCase().includes(query.trim().toLowerCase()))).slice(0, 30) : [];

  React.useEffect(() => {
    if (!open || !query.trim() || !inputRef.current) return;
    const updatePosition = () => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const maxHeight = Math.min(230, window.innerHeight - 24);
      const roomBelow = window.innerHeight - rect.bottom;
      const placeAbove = roomBelow < Math.min(230, 180) && rect.top > roomBelow;
      setPopupStyle({
        position: "fixed",
        zIndex: 99999,
        left: Math.max(8, rect.left),
        width: rect.width,
        maxHeight,
        ...(placeAbove
          ? { bottom: window.innerHeight - rect.top + 5 }
          : { top: rect.bottom + 5 })
      });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, query]);

  const popup = open && query.trim() ? createPortal(
    <div style={{ ...popupStyle, overflowY: "auto", background: "#fff", border: "1px solid #d0d5dd", borderRadius: 7, boxShadow: "0 8px 20px rgba(16,24,40,.18)" }}>
      {results.length ? results.map(deal => <button key={deal.id} type="button" onClick={() => { onSelect(deal.id); setQuery(""); setOpen(false); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 10px", border: 0, borderBottom: "1px solid #f0f1f3", background: "#fff", cursor: "pointer", fontSize: 12 }}><strong>{deal.contract_number || "No contract"}</strong><div>{deal.customer_name || "Unknown customer"} · {deal.postcode || "No postcode"}</div></button>) : <div style={{ padding: 10, fontSize: 12, color: "#667085" }}>No matching contracts found.</div>}
      <button type="button" onClick={() => { setOpen(false); setQuery(""); }} style={{ width: "100%", padding: 7, border: 0, background: "#f8fafc", fontSize: 11, cursor: "pointer" }}>Close</button>
    </div>,
    document.body
  ) : null;

  return <div style={{ position: "relative", width: "100%" }}>
    <input ref={inputRef} value={query} disabled={disabled} onFocus={() => setOpen(true)} onChange={e => { setQuery(e.target.value); setOpen(true); }} placeholder={selected ? label(selected) : "Search name, postcode or contract number"} style={{ width: "100%", padding: "8px 9px", border: "1px solid #d0d5dd", borderRadius: 6, boxSizing: "border-box", fontSize: 12 }} />
    {selectedDealId && <button type="button" disabled={disabled} onClick={() => { onSelect(""); setQuery(""); setOpen(false); }} style={{ marginTop: 4, border: 0, background: "transparent", color: "#b42318", fontSize: 11, cursor: "pointer", padding: 0 }}>Remove allocation</button>}
    {popup}
  </div>;
}
