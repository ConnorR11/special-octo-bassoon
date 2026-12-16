import React, { useEffect, useMemo, useState } from "react";
import { Search, RefreshCw, AlertCircle, CheckCircle2, FileText } from "lucide-react";
import { supabase } from "../lib/supabase";
import DigitalPageHeader from "../components/DigitalPageHeader";

const money = value => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value || 0));
const excludedStatuses = new Set(["DELETED", "VOIDED", "DRAFT"]);
const isAdminFee = line => String(line.account_code || "").trim() === "4100" || /^admin\s*fee(s)?$/i.test(String(line.description || "").trim());

export default function XeroInvoicesToMake({ onSelectDeal }) {
  const [deals, setDeals] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [lines, setLines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let live = true;
    async function load() {
      setLoading(true); setError("");
      try {
        const pageSize = 1000;
        const allDeals = [];
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await supabase.from("deals")
            .select("id,contract_number,customer_name,postcode,product,net_value,deal_value,sale_date,pipedrive_stage,salesperson_name,branch")
            .order("sale_date", { ascending: false }).range(offset, offset + pageSize - 1);
          if (error) throw error;
          allDeals.push(...(data || []));
          if (!data || data.length < pageSize) break;
        }

        const allDocs = [];
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await supabase.from("xero_documents")
            .select("id,document_type,document_number,reference,status,document_date,contact_name")
            .in("document_type", ["ACCREC", "ACCRECCREDIT"])
            .order("document_date", { ascending: false }).range(offset, offset + pageSize - 1);
          if (error) throw error;
          allDocs.push(...(data || []));
          if (!data || data.length < pageSize) break;
        }

        const allLines = [];
        const ids = allDocs.map(doc => doc.id);
        for (let i = 0; i < ids.length; i += 100) {
          const { data, error } = await supabase.from("xero_document_lines")
            .select("document_id,deal_id,account_code,line_amount,tax_amount,description")
            .in("document_id", ids.slice(i, i + 100));
          if (error) throw error;
          allLines.push(...(data || []));
        }
        if (!live) return;
        setDeals(allDeals); setDocuments(allDocs); setLines(allLines);
      } catch (e) {
        if (live) setError(e?.message || "Unable to load invoice comparison.");
      } finally {
        if (live) setLoading(false);
      }
    }
    load();
    return () => { live = false; };
  }, [refresh]);

  const rows = useMemo(() => {
    const validDocs = documents.filter(doc => !excludedStatuses.has(String(doc.status || "").trim().toUpperCase()));
    const docMap = new Map(validDocs.map(doc => [doc.id, doc]));
    const dealById = new Map(deals.map(deal => [deal.id, deal]));
    const dealByContract = new Map(deals.map(deal => [String(deal.contract_number || "").trim().toLowerCase(), deal]).filter(([key]) => key));
    const totals = new Map();
    lines.forEach(line => {
      const doc = docMap.get(line.document_id);
      if (!doc || isAdminFee(line)) return;
      let deal = line.deal_id ? dealById.get(line.deal_id) : null;
      if (!deal && doc.document_type === "ACCRECCREDIT") deal = dealByContract.get(String(doc.reference || "").trim().toLowerCase());
      if (!deal) return;
      const raw = Number(line.line_amount || 0) + Number(line.tax_amount || 0);
      const amount = doc.document_type === "ACCRECCREDIT" ? -Math.abs(raw) : raw;
      const current = totals.get(deal.id) || { total: 0, invoices: 0, credits: 0, docs: [] };
      current.total += amount;
      if (doc.document_type === "ACCRECCREDIT") current.credits += 1; else current.invoices += 1;
      current.docs.push(doc);
      totals.set(deal.id, current);
    });
    return deals
      .filter(deal => String(deal.sale_date || "") >= "2026-01-01" && Number(deal.net_value || 0) !== 0 && !["customer cancelled", "decline"].includes(String(deal.pipedrive_stage || "").trim().toLowerCase()))
      .map(deal => {
        const xero = totals.get(deal.id) || { total: 0, invoices: 0, credits: 0, docs: [] };
        const pipedrive = Number(deal.deal_value || 0);
        const difference = pipedrive - xero.total;
        return { ...deal, xeroNet: xero.total, difference, invoiceCount: xero.invoices, creditCount: xero.credits, documents: xero.docs, needsInvoice: difference > 0.01, overInvoiced: difference < -0.01 };
      })
      .sort((a, b) => Number(b.difference) - Number(a.difference));
  }, [deals, documents, lines]);

  const filtered = useMemo(() => rows.filter(row => {
    const q = search.trim().toLowerCase();
    const matchesSearch = !q || [row.customer_name, row.contract_number, row.postcode, row.product, row.salesperson_name, row.pipedrive_stage].filter(Boolean).join(" ").toLowerCase().includes(q);
    const matchesFilter = filter === "all" || (filter === "needed" && row.needsInvoice) || (filter === "matched" && !row.needsInvoice && !row.overInvoiced) || (filter === "over" && row.overInvoiced);
    return matchesSearch && matchesFilter;
  }), [rows, search, filter]);

  const totalPipedrive = filtered.reduce((sum, row) => sum + Number(row.deal_value || 0), 0);
  const totalXero = filtered.reduce((sum, row) => sum + row.xeroNet, 0);
  const totalGap = totalPipedrive - totalXero;
  const neededCount = rows.filter(row => row.needsInvoice).length;

  return <section style={{ maxWidth: "100%", minWidth: 0 }}>
    <DigitalPageHeader title="Xero Invoices to Make" subtitle="Compare each job's Pipedrive gross value against sales invoices and credit notes allocated in Xero. Admin fees are excluded." />
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, margin: "14px 0" }}>
      {[["Jobs", filtered.length], ["Invoices to make", filtered.filter(row => row.needsInvoice).length], ["Pipedrive gross", money(totalPipedrive)], ["Xero gross", money(totalXero)], ["Difference", money(totalGap)]].map(([label, value]) => <div key={label} style={{ flex: "1 1 145px", minWidth: 130, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 9, padding: "11px 13px" }}><div style={{ color: "#64748b", fontSize: 10, fontWeight: 700, textTransform: "uppercase" }}>{label}</div><div style={{ marginTop: 4, color: "#1e293b", fontSize: 17, fontWeight: 800 }}>{value}</div></div>)}
    </div>
    <div style={{ display: "flex", gap: 9, flexWrap: "wrap", marginBottom: 12 }}>
      <div style={{ position: "relative", flex: "1 1 300px" }}><Search size={15} style={{ position: "absolute", left: 11, top: 12, color: "#94a3b8" }}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search customer, contract, postcode or product" style={{ width: "100%", boxSizing: "border-box", height: 38, border: "1px solid #d7dee8", borderRadius: 7, padding: "0 12px 0 34px", fontSize: 11 }}/></div>
      <select value={filter} onChange={e => setFilter(e.target.value)} style={{ height: 38, border: "1px solid #d7dee8", borderRadius: 7, padding: "0 10px", background: "#fff", fontSize: 11 }}><option value="all">All jobs</option><option value="needed">Invoices needed</option><option value="matched">Matched</option><option value="over">Xero exceeds Pipedrive</option></select>
      <button onClick={() => setRefresh(v => v + 1)} disabled={loading} style={{ height: 38, border: "1px solid #d7dee8", borderRadius: 7, background: "#fff", padding: "0 12px", display: "inline-flex", alignItems: "center", gap: 7, cursor: "pointer", fontSize: 11 }}><RefreshCw size={14}/> Refresh</button>
    </div>
    {error ? <div style={{ padding: 18, border: "1px solid #fecaca", background: "#fef2f2", borderRadius: 8, color: "#991b1b", fontSize: 12 }}><AlertCircle size={15} style={{ verticalAlign: "middle", marginRight: 7 }}/>{error}</div> : loading ? <div style={{ padding: 35, textAlign: "center", color: "#64748b", fontSize: 12 }}>Loading jobs and Xero sales documents…</div> : <div style={{ overflowX: "auto", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 9 }}>
      <table style={{ width: "100%", minWidth: 930, borderCollapse: "collapse", fontSize: 11 }}>
        <thead><tr style={{ background: "#f8fafc", color: "#64748b", textAlign: "left" }}>{["Job / Customer", "Sale date", "Pipedrive gross", "Xero gross (invoices less credits)", "Difference", "Xero docs", "Status"].map(h => <th key={h} style={{ padding: "11px 12px", borderBottom: "1px solid #e2e8f0", whiteSpace: "nowrap", fontSize: 10 }}>{h}</th>)}</tr></thead>
        <tbody>{filtered.map(row => <tr key={row.id} onClick={() => onSelectDeal?.(row)} style={{ borderBottom: "1px solid #eef2f6", cursor: onSelectDeal ? "pointer" : "default" }}>
          <td style={{ padding: "10px 12px" }}><div style={{ color: "#1e293b", fontWeight: 700 }}>{row.customer_name || "Unnamed customer"}</div><div style={{ color: "#94a3b8", marginTop: 3 }}>{row.contract_number || "No contract"} · {row.postcode || "No postcode"}</div></td>
          <td style={{ padding: "10px 12px", color: "#64748b", whiteSpace: "nowrap" }}>{row.sale_date ? new Date(row.sale_date).toLocaleDateString("en-GB") : "—"}</td>
          <td style={{ padding: "10px 12px", fontWeight: 650 }}>{money(row.deal_value)}</td>
          <td style={{ padding: "10px 12px", fontWeight: 650 }}>{money(row.xeroNet)}</td>
          <td style={{ padding: "10px 12px", fontWeight: 750, color: row.needsInvoice ? "#b54708" : row.overInvoiced ? "#b42318" : "#067647" }}>{money(row.difference)}</td>
          <td style={{ padding: "10px 12px", color: "#64748b" }}>{row.invoiceCount} invoice{row.invoiceCount === 1 ? "" : "s"} · {row.creditCount} credit{row.creditCount === 1 ? "" : "s"}</td>
          <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{row.needsInvoice ? <span style={{ color: "#b54708", display: "inline-flex", gap: 5, alignItems: "center", fontWeight: 700 }}><AlertCircle size={13}/> Invoice needed</span> : row.overInvoiced ? <span style={{ color: "#b42318", fontWeight: 700 }}>Check Xero</span> : <span style={{ color: "#067647", display: "inline-flex", gap: 5, alignItems: "center", fontWeight: 700 }}><CheckCircle2 size={13}/> Matched</span>}</td>
        </tr>)}
        {!filtered.length && <tr><td colSpan={7} style={{ padding: 35, textAlign: "center", color: "#94a3b8" }}><FileText size={22}/><div style={{ marginTop: 7 }}>No jobs match these filters.</div></td></tr>}</tbody>
      </table>
    </div>}
    {!loading && !error && <div style={{ marginTop: 9, color: "#94a3b8", fontSize: 10 }}>Showing {filtered.length} of {rows.length} jobs · {neededCount} jobs currently have a positive Pipedrive-to-Xero difference. Credit notes reduce the Xero gross total.</div>}
  </section>;
}
