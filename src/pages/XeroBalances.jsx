import React, { useEffect, useMemo, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { supabase } from "../lib/supabase";
import DigitalPageHeader from "../components/DigitalPageHeader";

const PAGE_SIZE = 1000;
const money = value => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(Number(value || 0));
const dateLabel = value => value ? new Date(value + "T00:00:00").toLocaleDateString("en-GB") : "—";
const excluded = ["DELETED", "VOIDED", "DRAFT"];

export default function XeroBalances({ onSelectDeal }) {
  const [documents, setDocuments] = useState([]);
  const [lines, setLines] = useState([]);
  const [deals, setDeals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let live = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const allDocs = [];
        for (let offset = 0; ; offset += PAGE_SIZE) {
          const { data, error: queryError } = await supabase.from("xero_documents")
            .select("id,document_type,document_number,reference,status,contact_name,document_date,due_date,total,amount_paid,amount_due,currency_code,raw_data")
            .eq("document_type", "ACCREC")
            .order("due_date", { ascending: true, nullsFirst: false })
            .range(offset, offset + PAGE_SIZE - 1);
          if (queryError) throw queryError;
          allDocs.push(...(data || []));
          if (!data || data.length < PAGE_SIZE) break;
        }
        const normalizedDocs = allDocs.map(doc => {
          const raw = doc.raw_data || {};
          return {
            ...doc,
            total: doc.total ?? raw.Total ?? 0,
            amount_paid: doc.amount_paid ?? raw.AmountPaid ?? 0,
            amount_due: doc.amount_due ?? raw.AmountDue ?? 0,
            document_date: doc.document_date || raw.DateString || "",
            due_date: doc.due_date || raw.DueDateString || "",
            document_number: doc.document_number || raw.InvoiceNumber || "",
            reference: doc.reference || raw.Reference || "",
            contact_name: doc.contact_name || raw.Contact?.Name || "",
          };
        });
        const activeDocs = normalizedDocs.filter(doc => !excluded.includes(String(doc.status || "").toUpperCase()) && Number(doc.amount_due || 0) > 0.01);
        const docIds = activeDocs.map(doc => doc.id);
        const allLines = [];
        for (let i = 0; i < docIds.length; i += 100) {
          const { data, error: lineError } = await supabase.from("xero_document_lines")
            .select("document_id,deal_id")
            .in("document_id", docIds.slice(i, i + 100));
          if (lineError) throw lineError;
          allLines.push(...(data || []));
        }
        const allDeals = [];
        const dealIds = [...new Set(allLines.map(line => line.deal_id).filter(Boolean))];
        for (let i = 0; i < dealIds.length; i += 100) {
          const { data, error: dealError } = await supabase.from("deals")
            .select("id,contract_number,customer_name,postcode")
            .in("id", dealIds.slice(i, i + 100));
          if (dealError) throw dealError;
          allDeals.push(...(data || []));
        }
        if (!live) return;
        setDocuments(activeDocs);
        setLines(allLines);
        setDeals(allDeals);
      } catch (e) {
        if (live) setError(e?.message || "Unable to load unpaid invoices.");
      } finally {
        if (live) setLoading(false);
      }
    }
    load();
    return () => { live = false; };
  }, [refresh]);

  const rows = useMemo(() => {
    const dealMap = new Map(deals.map(deal => [deal.id, deal]));
    const byDocument = new Map();
    lines.forEach(line => {
      if (!line.deal_id) return;
      const current = byDocument.get(line.document_id) || [];
      const deal = dealMap.get(line.deal_id);
      if (deal && !current.some(item => item.id === deal.id)) current.push(deal);
      byDocument.set(line.document_id, current);
    });
    const today = new Date();
    const todayKey = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
    return documents.map(doc => {
      const outstanding = Math.max(0, Number(doc.amount_due || 0));
      const invoiceDeals = byDocument.get(doc.id) || [];
      const dueDate = doc.due_date || "";
      const overdue = !!dueDate && dueDate < todayKey;
      const overdueDays = overdue ? Math.floor((new Date(todayKey + "T00:00:00") - new Date(dueDate + "T00:00:00")) / 86400000) : 0;
      return { ...doc, outstanding, invoiceDeals, overdue, overdueDays };
    }).sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.due_date || "9999").localeCompare(String(b.due_date || "9999")));
  }, [documents, lines, deals]);

  const filteredRows = rows.filter(row => {
    const matchesSearch = [row.document_number, row.reference, row.contact_name, ...row.invoiceDeals.map(deal => deal.contract_number), ...row.invoiceDeals.map(deal => deal.customer_name)]
      .join(" ").toLowerCase().includes(search.trim().toLowerCase());
    const matchesFilter = filter === "all" || (filter === "overdue" ? row.overdue : !row.overdue);
    return matchesSearch && matchesFilter;
  });
  const totalOutstanding = filteredRows.reduce((sum, row) => sum + row.outstanding, 0);
  const overdueTotal = filteredRows.filter(row => row.overdue).reduce((sum, row) => sum + row.outstanding, 0);

  return <section>
    <DigitalPageHeader title="Balances" subtitle="All unpaid and partially paid Xero sales invoices, including their outstanding balances." />
    {error && <div style={{ margin: "12px 0", padding: 12, borderRadius: 8, background: "#fef3f2", color: "#b42318" }}>{error}</div>}
    <div className="xr-kpis" style={{ marginBottom: 16 }}>
      <div className="xr-panel"><div className="xr-muted">Unpaid invoices</div><div className="text-2xl font-semibold">{filteredRows.length.toLocaleString("en-GB")}</div></div>
      <div className="xr-panel"><div className="xr-muted">Outstanding balance</div><div className="text-2xl font-semibold">{money(totalOutstanding)}</div></div>
      <div className="xr-panel"><div className="xr-muted">Overdue balance</div><div className="text-2xl font-semibold">{money(overdueTotal)}</div></div>
    </div>
    <div className="xr-panel" style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ position: "relative" }}>
            <Search size={15} style={{ position: "absolute", left: 10, top: 11, color: "#98a2b3" }}/>
            <input className="xr-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search invoice, customer or contract" style={{ paddingLeft: 32, minWidth: 280 }}/>
          </div>
          <select className="xr-date-input" value={filter} onChange={event => setFilter(event.target.value)}>
            <option value="all">All unpaid</option><option value="overdue">Overdue</option><option value="not-overdue">Not overdue</option>
          </select>
        </div>
        <button type="button" className="xr-primary-button" onClick={() => setRefresh(value => value + 1)} disabled={loading}><RefreshCw size={14} style={{ display: "inline", marginRight: 6 }}/>{loading ? "Refreshing…" : "Refresh"}</button>
      </div>
    </div>
    <div className="xr-panel" style={{ padding: 0, overflow: "hidden" }}>
      <div className="xr-table-wrap"><table className="xr-table">
        <thead><tr>{["Invoice","Customer","Contract","Invoice date","Due date","Invoice total","Paid","Outstanding","Status"].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>
          {loading ? <tr><td colSpan="9" className="xr-empty">Loading unpaid invoices…</td></tr>
            : filteredRows.length ? filteredRows.map(row => <tr key={row.id}>
              <td>{row.document_number || row.reference || "—"}</td>
              <td>{row.contact_name || "—"}</td>
              <td>{row.invoiceDeals.length ? row.invoiceDeals.map(deal => <button key={deal.id} type="button" className="xr-link-button" onClick={() => onSelectDeal?.(deal)}>{deal.contract_number || deal.customer_name}</button>) : "—"}</td>
              <td>{dateLabel(row.document_date)}</td>
              <td>{dateLabel(row.due_date)}</td>
              <td>{money(row.total)}</td>
              <td>{money(row.amount_paid)}</td>
              <td style={{ fontWeight: 700 }}>{money(row.outstanding)}</td>
              <td><span style={{ color: row.overdue ? "#b42318" : "#b54708", fontWeight: 700 }}>{row.overdue ? `Overdue · ${row.overdueDays}d` : "Awaiting payment"}</span></td>
            </tr>) : <tr><td colSpan="9" className="xr-empty">{search ? "No matching unpaid invoices." : "No unpaid invoices."}</td></tr>}
        </tbody>
      </table></div>
    </div>
    <p className="xr-muted xr-note" style={{ marginTop: 10 }}>This page lists Xero sales invoices (ACCREC) with an outstanding amount greater than 1p. Partially paid invoices are included. Draft, voided and deleted invoices are excluded. Supplier bills are not included.</p>
  </section>;
}
