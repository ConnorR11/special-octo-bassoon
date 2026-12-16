import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import DigitalPageHeader from "../components/DigitalPageHeader";
import XeroBills from "./XeroBills";

const number = value => new Intl.NumberFormat("en-GB").format(Number(value || 0));
const dateTime = value => value ? new Date(value).toLocaleString("en-GB") : "—";

const types = [
  { key: "ACCREC", label: "Sales invoices", fn: "xero-sync-sales-invoices", event: "sales_invoice_sync" },
  { key: "ACCPAY", label: "Supplier bills", fn: "xero-sync-supplier-bills", event: "supplier_bill_sync" },
  { key: "PURCHASEORDER", label: "Purchase orders", fn: "xero-sync-purchase-orders", event: "purchase_order_sync" },
  { key: "ACCRECCREDIT", label: "Sales credit notes", fn: "xero-sync-sales-credit-notes", event: "sales_credit_note_sync" },
  { key: "ACCPAYCREDIT", label: "Supplier credit notes", fn: "xero-sync-supplier-credit-notes", event: "supplier_credit_note_sync" },
  { key: "MANUALJOURNAL", label: "Manual journals", fn: "xero-sync-financial-records", event: "manual_journal_sync", generic: true },
];

export default function XeroSyncStatus() {
  const [counts, setCounts] = useState({});
  const [logs, setLogs] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [running, setRunning] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [connection, setConnection] = useState(null);
  const [connecting, setConnecting] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!supabase) return;
    if (quiet) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const nextCounts = {};
      for (const type of types) {
        const { count, error: countError } = await supabase.from("xero_documents")
          .select("id", { count: "exact", head: true }).eq("document_type", type.key);
        if (countError) throw countError;
        const { data, error: logError } = await supabase.from("integration_event_logs")
          .select("id,status,received_at,processed_at,error_message,result")
          .eq("provider", "xero").eq("event_name", type.event)
          .order("received_at", { ascending: false }).limit(1).maybeSingle();
        if (logError) throw logError;
        nextCounts[type.key] = count || 0;
        setLogs(current => ({ ...current, [type.key]: data || null }));
      }
      setCounts(nextCounts);
    } catch (e) {
      setError(e?.message || "Unable to load Xero sync status.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadConnection = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke("xero-oauth", { body: { action: "status" } });
    if (error) throw error;
    setConnection(data || { connected: false });
  }, []);
  useEffect(() => { load(); loadConnection().catch(e => setError(e?.message || "Unable to check Xero connection.")); }, [load, loadConnection]);

  const connectXero = async () => {
    setConnecting(true);
    try {
      const { data, error } = await supabase.functions.invoke("xero-oauth", { body: { action: "start" } });
      if (error) throw error;
      if (!data?.authorizationUrl) throw new Error(data?.error || "Xero did not return an authorisation link.");
      window.location.assign(data.authorizationUrl);
    } catch (e) {
      setError(e?.message || "Unable to connect to Xero.");
      setConnecting(false);
    }
  };

  const runImport = async type => {
    if (running) return;
    setRunning(type.key);
    setError("");
    setNotice("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error("Your CRM session has expired. Please sign in again.");
      const { data, error: invokeError } = await supabase.functions.invoke(type.fn, {
        body: type.generic ? { action: "sync", documentType: type.key } : { action: "sync", ...(type.key === "ACCPAYCREDIT" ? { batchSize: 250 } : {}) },
        headers: { Authorization: "Bearer " + token }
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setNotice(data?.complete ? type.label + " import completed." : type.label + " batch imported. Run again to continue.");
      await load(true);
    } catch (e) {
      setError(e?.message || "Xero import failed.");
      await load(true);
    } finally {
      setRunning("");
    }
  };

  const runAllImports = async () => {
    if (running) return;
    setRunning("ALL");
    setError("");
    setNotice("");
    const summaries = [];
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error("Your CRM session has expired. Please sign in again.");
      for (const type of types) {
        let complete = false;
        let batches = 0;
        let imported = 0;
        while (!complete && batches < 20) {
          const { data, error: invokeError } = await supabase.functions.invoke(type.fn, {
            body: type.generic ? { action: "sync", documentType: type.key } : { action: "sync" },
            headers: { Authorization: "Bearer " + token }
          });
          if (invokeError) throw new Error(type.label + ": " + invokeError.message);
          if (data?.error) throw new Error(type.label + ": " + data.error);
          complete = data?.complete === true;
          imported += Number(data?.imported || 0);
          batches += 1;
          setNotice("Importing all Xero records… " + type.label + ": " + number(imported) + " imported" + (complete ? " (complete)." : " (continuing…)"));
          if (!complete && batches >= 20) throw new Error(type.label + " has more records remaining. Run Import all again to continue.");
        }
        summaries.push(type.label + ": " + number(imported));
      }
      setNotice("All Xero imports completed. " + summaries.join(" · "));
    } catch (e) {
      setError(e?.message || "One or more Xero imports failed. You can run Import all again; existing records are updated rather than duplicated.");
    } finally {
      setRunning("");
      await load(true);
    }
  };

  const [nominalRows, setNominalRows] = useState([]);
  const [nominalLoading, setNominalLoading] = useState(false);
  const [nominalError, setNominalError] = useState("");

  const loadNominalReconciliation = useCallback(async () => {
    if (!supabase) return;
    setNominalLoading(true);
    setNominalError("");
    try {
      const { data, error } = await supabase.from("xero_nominal_reconciliation")
        .select("nominal_code,nominal_name,crm_total,xero_total,difference,line_count,period_end,refreshed_at")
        .order("nominal_code", { ascending: true });
      if (error) throw error;
      if (data?.length) { setNominalRows(data); return; }
      const { data: crm, error: crmError } = await supabase.from("xero_nominal_reconciliation_crm")
        .select("nominal_code,nominal_name,crm_total,line_count").order("nominal_code", { ascending: true });
      if (crmError) throw crmError;
      setNominalRows((crm || []).map(row => ({ ...row, xero_total: null, difference: null })));
    } catch (e) {
      setNominalError(e?.message || "Unable to load nominal code totals.");
    } finally {
      setNominalLoading(false);
    }
  }, []);

  const runNominalReconciliation = async () => {
    setNominalLoading(true);
    setNominalError("");
    try {
      const { data, error } = await supabase.functions.invoke("xero-nominal-reconciliation", { body: { action: "run" } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error + (data.details ? " " + JSON.stringify(data.details) : "") + (data.httpStatus ? " (HTTP " + data.httpStatus + ")" : ""));
      await loadNominalReconciliation();
    } catch (e) {
      setNominalError(e?.message || "Unable to compare CRM and Xero nominal codes.");
    } finally {
      setNominalLoading(false);
    }
  };

  useEffect(() => { loadNominalReconciliation(); }, [loadNominalReconciliation]);

  const totalImported = Object.values(counts).reduce((sum, value) => sum + Number(value || 0), 0);
  const totalRemaining = types.reduce((sum, type) => {
    const value = logs[type.key]?.result?.remainingEstimate;
    return sum + (value != null && Number.isFinite(Number(value)) ? Number(value) : 0);
  }, 0);
  const hasRemainingEstimate = types.some(type => logs[type.key]?.result?.remainingEstimate != null && Number.isFinite(Number(logs[type.key].result.remainingEstimate)));

  return (
    <div style={{ paddingBottom: 32 }}>
      <DigitalPageHeader title="Xero Sync Status" subtitle="Import and monitor Xero financial records in the CRM" />
      <div className="card" style={{ marginTop: 18, padding: 22 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div><div style={{ fontSize: 17, fontWeight: 700, color: "#172b3a" }}>Xero organisation</div><div style={{ fontSize: 13, color: "#667085", marginTop: 5 }}>{connection?.connected ? connection.tenantName : "No Xero organisation connected"}</div></div>
          <span style={{ fontSize: 12, fontWeight: 700, padding: "6px 10px", borderRadius: 20, background: connection?.connected ? "#e8f7ee" : "#f2f4f7", color: connection?.connected ? "#167344" : "#667085" }}>{connection?.connected ? "Connected" : "Not connected"}</span>
        </div>
        <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
          <button className="btn btn-primary" onClick={connectXero} disabled={connecting}>{connecting ? "Opening Xero…" : connection?.connected ? "Reconnect Xero" : "Connect to Xero"}</button>
          <button className="btn btn-secondary" onClick={async () => { await loadConnection(); await load(true); }}>Refresh status</button>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", margin: "18px 0" }}>
        <div style={{ color: "#64748b", fontSize: 13 }}>Live totals from Xero documents stored in the CRM.</div>
        <button className="btn btn-secondary" onClick={() => load(true)} disabled={refreshing || loading}>{refreshing ? "Refreshing…" : "Refresh status"}</button>
      </div>
      {error && <div style={{ background: "#fef2f2", color: "#991b1b", border: "1px solid #fecaca", padding: 12, borderRadius: 8, marginBottom: 14 }}>{error}</div>}
      {notice && <div style={{ background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0", padding: 12, borderRadius: 8, marginBottom: 14 }}>{notice}</div>}
      <div className="card" style={{ padding: 18, marginBottom: 18, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
        <div><div style={{ fontWeight: 700, fontSize: 16 }}>Import all Xero records</div><div style={{ color: "#64748b", fontSize: 13, marginTop: 4 }}>Runs each available import in sequence: sales invoices, supplier bills, purchase orders, credit notes, manual journals.</div></div>
        <button className="btn btn-primary" onClick={runAllImports} disabled={!!running || loading || !connection?.connected}>{running === "ALL" ? "Importing all records…" : "Import all"}</button>
      </div>
      <section className="card" style={{ padding: 18, marginBottom: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
          <div><div style={{ color: "#64748b", fontSize: 13 }}>Total imported</div><div style={{ fontSize: 28, fontWeight: 700 }}>{loading ? "…" : number(totalImported)}</div><div style={{ color: "#64748b", fontSize: 12 }}>Documents and accounting records currently stored in the CRM</div></div>
          <div style={{ marginLeft: "auto", marginRight: 18 }}><div style={{ color: "#64748b", fontSize: 13 }}>Estimated remaining total</div><div style={{ fontSize: 28, fontWeight: 700 }}>{loading || !hasRemainingEstimate ? "—" : number(totalRemaining)}</div><div style={{ color: "#64748b", fontSize: 12 }}>Across document types with an available estimate</div></div>
          <button className="btn btn-secondary" onClick={() => load(true)} disabled={refreshing || loading}>{refreshing ? "Refreshing…" : "Refresh status"}</button>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 1050 }}>
            <thead><tr style={{ textAlign: "left", borderBottom: "1px solid #e2e8f0", color: "#64748b" }}>
              <th style={{ padding: "11px 9px" }}>Document type</th>
              <th style={{ padding: "11px 9px", textAlign: "right" }}>Imported in CRM</th>
              <th style={{ padding: "11px 9px", textAlign: "right" }}>Estimated remaining</th>
              <th style={{ padding: "11px 9px" }}>Status</th>
              <th style={{ padding: "11px 9px" }}>Progress</th>
              <th style={{ padding: "11px 9px" }}>Last run</th>
              <th style={{ padding: "11px 9px" }}>Last completed</th>
              <th style={{ padding: "11px 9px", textAlign: "right" }}>Xero pages</th>
              <th style={{ padding: "11px 9px", textAlign: "right" }}>Action</th>
            </tr></thead>
            <tbody>
              {types.map(type => {
                const log = logs[type.key];
                const result = log?.result || {};
                const remaining = Number.isFinite(Number(result.remainingEstimate)) ? Number(result.remainingEstimate) : null;
                const pageCount = Number(result.pageCount || 0);
                const nextPage = Number(result.nextPage || 0);
                const progress = pageCount > 0 && nextPage > 0 ? Math.max(0, Math.min(100, ((nextPage - 1) / pageCount) * 100)) : null;
                const status = log?.status || "No sync yet";
                return <tr key={type.key} style={{ borderBottom: "1px solid #edf0f3" }}>
                  <td style={{ padding: "12px 9px", fontWeight: 650, whiteSpace: "nowrap" }}>{type.label}</td>
                  <td style={{ padding: "12px 9px", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{loading ? "…" : number(counts[type.key])}</td>
                  <td style={{ padding: "12px 9px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{remaining === null ? "—" : number(remaining)}</td>
                  <td style={{ padding: "12px 9px" }}><span style={{ display: "inline-block", fontSize: 12, borderRadius: 20, padding: "4px 9px", background: status === "success" ? "#dcfce7" : status === "failed" ? "#fee2e2" : "#f1f5f9", color: status === "success" ? "#166534" : status === "failed" ? "#991b1b" : "#475569", whiteSpace: "nowrap" }}>{status}</span>{log?.error_message && <div style={{ color: "#b91c1c", fontSize: 11, marginTop: 4, maxWidth: 180 }}>{log.error_message}</div>}</td>
                  <td style={{ padding: "12px 9px", minWidth: 115 }}>{progress === null ? "—" : <div><div style={{ color: "#64748b", fontSize: 11, marginBottom: 4 }}>{Math.round(progress)}%</div><div style={{ height: 7, background: "#e2e8f0", borderRadius: 20, overflow: "hidden" }}><div style={{ height: "100%", width: progress + "%", background: "#2563eb", borderRadius: 20 }} /></div></div>}</td>
                  <td style={{ padding: "12px 9px", color: "#64748b", whiteSpace: "nowrap" }}>{dateTime(log?.received_at)}</td>
                  <td style={{ padding: "12px 9px", color: "#64748b", whiteSpace: "nowrap" }}>{dateTime(log?.processed_at)}</td>
                  <td style={{ padding: "12px 9px", textAlign: "right", whiteSpace: "nowrap" }}>{pageCount > 0 ? number(nextPage ? Math.max(0, nextPage - 1) : pageCount) + " / " + number(pageCount) : "—"}</td>
                  <td style={{ padding: "12px 9px", textAlign: "right" }}><button className="btn btn-primary" onClick={() => runImport(type)} disabled={!!running || loading || !connection?.connected} style={{ whiteSpace: "nowrap" }}>{running === type.key ? "Importing…" : "Import next batch"}</button></td>
                </tr>;
              })}
              <tr style={{ background: "#f8fafc", fontWeight: 700 }}>
                <td style={{ padding: "12px 9px" }}>Total</td>
                <td style={{ padding: "12px 9px", textAlign: "right" }}>{loading ? "…" : number(totalImported)}</td>
                <td style={{ padding: "12px 9px", textAlign: "right" }}>{loading || !hasRemainingEstimate ? "—" : number(totalRemaining)}</td><td colSpan="6" style={{ padding: "12px 9px", color: "#64748b", fontWeight: 400 }}>Estimated remaining total across document types with an available estimate. Totals count documents currently stored in the CRM.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <p style={{ color: "#64748b", fontSize: 12, marginTop: 16 }}>Imported totals count documents already saved in the CRM. Remaining is an estimate based on Xero pagination where available, not an exact lifetime reconciliation.</p>
      <div style={{ marginTop: 24 }}>
        <XeroBills embeddedPurchaseOrdersOnly />
      </div>
      <section className="card" style={{ marginTop: 24, padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
          <div><h2 style={{ margin: 0, fontSize: 19 }}>Nominal code reconciliation</h2><p style={{ color: "#64748b", fontSize: 13, margin: "5px 0 0" }}>All imported financial lines dated 1 January 2024 onwards. Credit notes reduce their nominal code. Lines without an account code are grouped as unallocated.</p></div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button className="btn btn-secondary" onClick={loadNominalReconciliation} disabled={nominalLoading}>Refresh table</button><button className="btn btn-primary" onClick={runNominalReconciliation} disabled={nominalLoading || !connection?.connected}>{nominalLoading ? "Comparing…" : "Compare with Xero"}</button></div>
        </div>
        {nominalError && <div style={{ color: "#991b1b", background: "#fef2f2", padding: 10, borderRadius: 8, marginBottom: 12 }}>{nominalError}</div>}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 700 }}>
            <thead><tr style={{ textAlign: "left", borderBottom: "1px solid #e2e8f0", color: "#64748b" }}>
              <th style={{ padding: "10px 8px" }}>Nominal code</th><th style={{ padding: "10px 8px" }}>Account name</th><th style={{ padding: "10px 8px", textAlign: "right" }}>CRM total</th><th style={{ padding: "10px 8px", textAlign: "right" }}>Lines</th><th style={{ padding: "10px 8px", textAlign: "right" }}>Xero total</th><th style={{ padding: "10px 8px", textAlign: "right" }}>Difference</th>
            </tr></thead>
            <tbody>
              {nominalLoading && !nominalRows.length ? <tr><td colSpan="6" style={{ padding: 18, color: "#64748b" }}>Loading nominal code totals…</td></tr> : nominalRows.map(row => <tr key={row.nominal_code} style={{ borderBottom: "1px solid #edf0f3", background: row.nominal_code === "UNALLOCATED" ? "#fff8e7" : "transparent" }}>
                <td style={{ padding: "10px 8px", fontWeight: 600 }}>{row.nominal_code === "UNALLOCATED" ? "—" : row.nominal_code}</td>
                <td style={{ padding: "10px 8px" }}>{row.nominal_name}</td>
                <td style={{ padding: "10px 8px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>£{number(row.crm_total)}</td>
                <td style={{ padding: "10px 8px", textAlign: "right" }}>{number(row.line_count)}</td>
                <td style={{ padding: "10px 8px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{row.xero_total == null ? "—" : "£" + number(row.xero_total)}</td>
                <td style={{ padding: "10px 8px", textAlign: "right", fontWeight: 600, color: row.difference == null ? "#64748b" : Math.abs(Number(row.difference)) < 0.01 ? "#15803d" : "#b91c1c" }}>{row.difference == null ? "—" : "£" + number(row.difference)}</td>
              </tr>)}
              {!nominalLoading && !nominalRows.length && !nominalError && <tr><td colSpan="6" style={{ padding: 18, color: "#64748b" }}>No nominal code lines found for this period.</td></tr>}
            </tbody>
          </table>
        </div>
        <p style={{ color: "#64748b", fontSize: 12, margin: "12px 0 0" }}>Comparison uses Xero's Profit and Loss report from 1 January 2024 to today. A positive difference means CRM is higher than Xero. Unallocated CRM lines remain visible but cannot be matched to a Xero nominal code.</p>
      </section>
    </div>
  );
}
